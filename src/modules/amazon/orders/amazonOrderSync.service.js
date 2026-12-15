import prisma from "../../../config/prisma.js";
import { getSpApiOrders, getSpApiOrderItems, getSpApiOrderAddress } from "./spApiOrders.service.js";
import { AMAZON_TO_ORDEROS_STATUS_MAP, MARKETPLACE_IDS } from "../common/constants.js";
import { amazonLogger } from "../common/logger.js";
import { getIO } from "../../../socket/socket.js";

/**
 * Synchronizes Amazon Orders for a specific marketplace account.
 * Supports both "INCREMENTAL" and "HISTORICAL" sync.
 */
export async function syncAmazonOrders({
  marketplaceAccountId,
  userId,
  syncType = "INCREMENTAL",
  lookbackDays = 7,
  triggeredBy = "AUTOMATIC",
}) {
  const startedAt = new Date();
  amazonLogger.info(`Starting Amazon Order Sync [${syncType}] for account ${marketplaceAccountId}`);

  // 1. Fetch account and connection
  const account = await prisma.marketplaceAccount.findFirst({
    where: { id: marketplaceAccountId, userId },
    include: {
      connection: true,
      sellerMarketplaces: { where: { isParticipating: true } },
    },
  });

  if (!account || !account.connection) {
    throw new Error("Marketplace account or connection not found.");
  }

  if (account.connection.status !== "CONNECTED") {
    throw new Error(`Cannot sync orders: connection status is ${account.connection.status}.`);
  }

  // 2. Resolve Marketplace IDs
  let marketplaceIds = account.sellerMarketplaces.map((m) => m.marketplaceId);
  if (marketplaceIds.length === 0) {
    // Default to region's primary marketplace or India
    marketplaceIds = [account.connection.defaultMarketplaceId || MARKETPLACE_IDS.IN.id];
  }

  // 3. Determine time filters
  let createdAfter = null;
  let lastUpdatedAfter = null;

  if (syncType === "INCREMENTAL") {
    if (account.connection.lastOrderSyncAt) {
      // Overlap by 30 minutes to account for eventual consistency
      const overlapTime = new Date(account.connection.lastOrderSyncAt.getTime() - 30 * 60 * 1000);
      lastUpdatedAfter = overlapTime.toISOString();
    } else {
      // Default to last 24 hours if never synced
      lastUpdatedAfter = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    }
  } else {
    // Historical sync: e.g. last N days
    createdAfter = new Date(Date.now() - (Number(lookbackDays) || 7) * 24 * 60 * 60 * 1000).toISOString();
  }

  // 4. Create initial Sync Log
  const syncLog = await prisma.amazonSyncLog.create({
    data: {
      userId,
      marketplaceAccountId,
      syncType: "ORDERS",
      status: "STARTED",
      startedAt,
      triggeredBy,
      details: {
        syncType,
        createdAfter,
        lastUpdatedAfter,
        marketplaceIds,
      },
    },
  });

  let totalProcessed = 0;
  let totalCreated = 0;
  let totalUpdated = 0;
  let totalFailed = 0;
  let nextToken = null;
  let pageCount = 0;
  const maxPages = 10; // Safety cap per batch run

  try {
    do {
      pageCount++;
      amazonLogger.info(`Fetching orders page ${pageCount} for account ${marketplaceAccountId}`);

      const result = await getSpApiOrders({
        marketplaceAccountId,
        marketplaceIds,
        createdAfter,
        lastUpdatedAfter,
        nextToken,
      });

      const orders = result.orders || [];
      nextToken = result.nextToken;

      for (const amzOrder of orders) {
        totalProcessed++;
        try {
          const res = await processSingleAmazonOrder({
            userId,
            marketplaceAccountId,
            amazonOrder: amzOrder,
          });

          if (res.isNew) totalCreated++;
          else totalUpdated++;
        } catch (orderErr) {
          totalFailed++;
          amazonLogger.error(`Failed to process Amazon order ${amzOrder.AmazonOrderId}`, {
            error: orderErr.message,
          });
        }
      }
    } while (nextToken && pageCount < maxPages);

    const completedAt = new Date();

    // 5. Update Connection lastOrderSyncAt & lastSyncAt
    await prisma.marketplaceConnection.update({
      where: { marketplaceAccountId },
      data: {
        lastOrderSyncAt: completedAt,
        lastSyncAt: completedAt,
        lastError: null,
      },
    });

    // 6. Complete Sync Log
    await prisma.amazonSyncLog.update({
      where: { id: syncLog.id },
      data: {
        status: totalFailed > 0 ? (totalCreated + totalUpdated > 0 ? "PARTIAL" : "FAILED") : "SUCCESS",
        completedAt,
        itemsProcessed: totalProcessed,
        itemsCreated: totalCreated,
        itemsUpdated: totalUpdated,
        itemsFailed: totalFailed,
      },
    });

    // 7. Emit Real-time Socket Event
    try {
      getIO()
        .to(`user:${userId}`)
        .emit("amazonSyncCompleted", {
          syncType: "ORDERS",
          marketplaceAccountId,
          totalProcessed,
          totalCreated,
          totalUpdated,
          totalFailed,
          completedAt,
        });
    } catch (e) {
      // Socket emission is non-blocking
    }

    return {
      success: true,
      totalProcessed,
      totalCreated,
      totalUpdated,
      totalFailed,
    };
  } catch (error) {
    amazonLogger.error("Amazon Order Sync failed", { marketplaceAccountId, error: error.message });

    await prisma.amazonSyncLog.update({
      where: { id: syncLog.id },
      data: {
        status: "FAILED",
        completedAt: new Date(),
        errorMessage: error.message,
        itemsProcessed: totalProcessed,
        itemsCreated: totalCreated,
        itemsUpdated: totalUpdated,
        itemsFailed: totalFailed,
      },
    });

    await prisma.marketplaceConnection.update({
      where: { marketplaceAccountId },
      data: { lastError: `Order Sync Error: ${error.message}` },
    });

    throw error;
  }
}

/**
 * Processes and saves a single Amazon order and its items into OrderOS.
 */
async function processSingleAmazonOrder({ userId, marketplaceAccountId, amazonOrder }) {
  const orderNumber = amazonOrder.AmazonOrderId;
  const rawStatus = amazonOrder.OrderStatus || "Unshipped";
  const mapped = AMAZON_TO_ORDEROS_STATUS_MAP[rawStatus] || {
    status: "PROCESSING",
    paymentStatus: "PAID",
  };

  const totalAmount = parseFloat(amazonOrder.OrderTotal?.Amount || "0");
  const purchaseDate = amazonOrder.PurchaseDate ? new Date(amazonOrder.PurchaseDate) : new Date();

  // Address if available
  const address = amazonOrder.ShippingAddress;
  const formattedAddress = address
    ? [address.AddressLine1, address.AddressLine2, address.City, address.StateOrRegion, address.PostalCode, address.CountryCode]
        .filter(Boolean)
        .join(", ")
    : null;

  // Check if order exists
  const existingOrder = await prisma.order.findUnique({
    where: {
      userId_orderNumber: {
        userId,
        orderNumber,
      },
    },
  });

  if (existingOrder && existingOrder.marketplaceAccountId !== marketplaceAccountId) {
    throw new Error("Order number already belongs to another or unassigned account.");
  }

  const orderData = {
    userId,
    marketplaceAccountId,
    orderNumber,
    channelOrderId: orderNumber,
    customerName: address?.Name || amazonOrder.BuyerInfo?.BuyerName || "Amazon Customer",
    customerEmail: amazonOrder.BuyerInfo?.BuyerEmail || null,
    customerPhone: address?.Phone || null,
    shippingAddress: formattedAddress,
    status: mapped.status,
    paymentStatus: mapped.paymentStatus,
    paymentMethod: amazonOrder.PaymentMethod || "Amazon Pay",
    totalAmount,
    amazonOrderStatus: rawStatus,
    fulfillmentChannel: amazonOrder.FulfillmentChannel, // MFN or AFN
    salesChannel: amazonOrder.SalesChannel,
    orderType: amazonOrder.OrderType,
    earliestShipDate: amazonOrder.EarliestShipDate ? new Date(amazonOrder.EarliestShipDate) : null,
    latestShipDate: amazonOrder.LatestShipDate ? new Date(amazonOrder.LatestShipDate) : null,
    isBusinessOrder: Boolean(amazonOrder.IsBusinessOrder),
    isPrime: Boolean(amazonOrder.IsPrime),
    purchaseDate,
    shipServiceLevel: amazonOrder.ShipServiceLevel,
  };

  let savedOrder;
  let isNew = false;

  if (existingOrder) {
    savedOrder = await prisma.order.update({
      where: { id: existingOrder.id, userId, marketplaceAccountId },
      data: orderData,
    });
  } else {
    isNew = true;
    savedOrder = await prisma.order.create({
      data: orderData,
    });
  }

  // Fetch Order Items
  try {
    const itemsRes = await getSpApiOrderItems(marketplaceAccountId, orderNumber);
    const items = itemsRes.orderItems || [];

    for (const item of items) {
      await processSingleAmazonOrderItem({
        userId,
        orderId: savedOrder.id,
        item,
      });
    }
  } catch (itemErr) {
    amazonLogger.warn(`Could not fetch items for order ${orderNumber}`, { error: itemErr.message });
  }

  return { order: savedOrder, isNew };
}

/**
 * Saves or updates a single order item and attempts to match with ProductVariant.
 */
async function processSingleAmazonOrderItem({ userId, orderId, item }) {
  const itemCode = item.OrderItemId;
  const sellerSku = item.SellerSKU || "";
  const asin = item.ASIN || "";
  const title = item.Title || `Amazon Item (${sellerSku || asin})`;
  const quantity = Number(item.QuantityOrdered) || 1;
  const itemPrice = parseFloat(item.ItemPrice?.Amount || "0");
  const itemTax = parseFloat(item.ItemTax?.Amount || "0");
  const shippingPrice = parseFloat(item.ShippingPrice?.Amount || "0");
  const shippingTax = parseFloat(item.ShippingTax?.Amount || "0");
  const unitPrice = quantity > 0 ? itemPrice / quantity : itemPrice;

  // Attempt to match with ProductVariant by sellerSku or asin
  let productVariantId = null;

  if (sellerSku) {
    const variant = await prisma.productVariant.findFirst({
      where: {
        variantSku: sellerSku,
        product: { userId },
      },
    });
    if (variant) productVariantId = variant.id;
  }

  if (!productVariantId && asin) {
    const variantByAsin = await prisma.productVariant.findFirst({
      where: {
        asin,
        product: { userId },
      },
    });
    if (variantByAsin) productVariantId = variantByAsin.id;
  }

  if (!productVariantId && sellerSku) {
    const mapping = await prisma.skuMapping.findFirst({
      where: {
        userId,
        OR: [{ shortSku: sellerSku }, { barcodeSku: sellerSku }, { fullSku: sellerSku }],
      },
    });
    if (mapping) {
      const variantByMapped = await prisma.productVariant.findFirst({
        where: {
          variantSku: mapping.shortSku,
          product: { userId },
        },
      });
      if (variantByMapped) productVariantId = variantByMapped.id;
    }
  }

  // Find existing order item by orderId & amazonOrderItemCode
  const existingItem = await prisma.orderItem.findFirst({
    where: {
      orderId,
      amazonOrderItemCode: itemCode,
    },
  });

  const itemData = {
    orderId,
    productVariantId,
    productName: title,
    sku: sellerSku || asin || "UNKNOWN-SKU",
    quantity,
    unitPrice,
    totalPrice: itemPrice,
    amazonOrderItemCode: itemCode,
    asin,
    sellerSku,
    itemTax,
    shippingPrice,
    shippingTax,
  };

  if (existingItem) {
    await prisma.orderItem.update({
      where: { id: existingItem.id },
      data: itemData,
    });
  } else {
    await prisma.orderItem.create({
      data: itemData,
    });
  }
}
