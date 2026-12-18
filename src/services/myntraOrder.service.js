import prisma from "../config/prisma.js";
import { getIO } from "../socket/socket.js";
import {
  getValidMyntraConnection,
  refreshMyntraToken,
} from "./marketplaceAccount.service.js";

function getMyntraWebhookBaseUrl() {
  const liveUrl = (
    process.env.BACKEND_PUBLIC_URL ||
    process.env.BACKEND_URL ||
    ""
  ).replace(/\/+$/, "");
  const localUrl = `http://localhost:${process.env.PORT || 5000}`;
  if (process.env.NODE_ENV === "development") {
    return localUrl;
  }
  return liveUrl || localUrl;
}

function isOrderTagLoopRequired(rawPayload) {
  const root = rawPayload && typeof rawPayload === "object" ? rawPayload : {};
  if (
    root.tagLoopRequired === true ||
    root.isTagLoopRequired === true ||
    root.tag_loop_required === true
  ) {
    return true;
  }
  if (Array.isArray(root.orderLineEntries)) {
    return root.orderLineEntries.some(
      (l) => l?.tagLoopRequired === true || l?.isTagLoopRequired === true
    );
  }
  return false;
}

function mapMyntraStatusToUi(rawStatus, onHold = false) {
  if (onHold) return "PRIORITY";
  const s = String(rawStatus || "").trim().toUpperCase();
  if (["PICKING", "PACKED", "RTD", "READY_TO_DISPATCH", "ACCEPTED"].includes(s)) {
    return "PICKING";
  }
  if (["RTS", "READY_TO_SHIP", "SHIPPED", "TRANSIT", "IN_TRANSIT", "DELIVERED"].includes(s)) {
    return "TRANSIT";
  }
  if (["PRIORITY", "ON_HOLD", "ONHOLD"].includes(s)) {
    return "PRIORITY";
  }
  return "OPEN";
}

function extractOrderFields(payload) {
  const root = payload?.data || payload?.order || payload || {};
  const sellerOrderId = String(
    root.sellerOrderId ||
      root.orderId ||
      root.order_id ||
      root.storeOrderId ||
      ""
  ).trim();

  const packetId =
    String(
      root.packetId ||
        root.packet_id ||
        root.sellerPacketId ||
        root.packets?.[0]?.packetId ||
        ""
    ).trim() || null;

  const trackingNumber =
    String(
      root.trackingNumber ||
        root.tracking_number ||
        root.awb ||
        root.packets?.[0]?.trackingNumber ||
        ""
    ).trim() || null;

  const warehouse =
    String(
      root.warehouse ||
        root.warehouseCode ||
        root.store_code ||
        root.storeCode ||
        root.store ||
        ""
    ).trim() || "WH1";

  const lines = Array.isArray(root.orderLineEntries)
    ? root.orderLineEntries
    : Array.isArray(root.orderLines)
      ? root.orderLines
      : Array.isArray(root.items)
        ? root.items
        : [];

  const skuList = [];
  let totalQty = 0;
  for (const line of lines) {
    const sku = String(line?.sku || line?.sellerSku || line?.itemSku || "").trim();
    if (sku) skuList.push(sku);
    const qty = Number(line?.quantity ?? line?.qty ?? 1);
    totalQty += Number.isFinite(qty) && qty > 0 ? qty : 1;
  }

  if (skuList.length === 0 && Array.isArray(root.skus)) {
    for (const s of root.skus) {
      if (s) skuList.push(String(s).trim());
    }
    if (totalQty === 0) totalQty = root.skus.length || 1;
  }

  const singleSku = String(root.sku || root.sellerSku || "").trim();
  if (skuList.length === 0 && singleSku) {
    skuList.push(singleSku);
  }

  const onHold = Boolean(root.onHold || root.isOnHold || String(root.status || "").toUpperCase() === "ON_HOLD");
  const status = mapMyntraStatusToUi(root.status || root.orderStatus, onHold);

  const rawDate = root.orderedOn || root.orderDate || root.createdAt || root.eventTime;
  const parsedDate = rawDate ? new Date(rawDate) : new Date();
  const orderedOn = Number.isNaN(parsedDate.getTime()) ? new Date() : parsedDate;

  return {
    sellerOrderId,
    packetId,
    trackingNumber,
    warehouse,
    sku: skuList.join(", ") || "—",
    orderLineIds: lines.length > 0 ? lines : null,
    itemsCount: lines.length || skuList.length || 1,
    quantity: totalQty || 1,
    status,
    onHold,
    orderedOn,
  };
}

async function callMyntraPartnerApi(
  connCtx,
  method,
  endpointPath,
  body = undefined,
  extraHeaders = {}
) {
  const buildHeaders = (token) => ({
    "Content-Type": "application/json",
    access_token: token,
    "x-partner-store": "Myntra",
    ...(connCtx.mockingPartnerName
      ? { "mocking-partner-name": connCtx.mockingPartnerName }
      : {}),
    ...extraHeaders,
  });

  const url = `${connCtx.gateway}${endpointPath}`;
  let res = await fetch(url, {
    method,
    headers: buildHeaders(connCtx.accessToken),
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });

  if (res.status === 401 && connCtx.refreshToken) {
    const newToken = await refreshMyntraToken(connCtx);
    connCtx.accessToken = newToken;
    res = await fetch(url, {
      method,
      headers: buildHeaders(newToken),
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
  }

  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }

  if (!res.ok) {
    const msg =
      json?.statusMessage ||
      json?.message ||
      json?.error ||
      (text ? `Myntra API error (${res.status}): ${text.slice(0, 250)}` : `Myntra API error (${res.status})`);
    const err = new Error(msg);
    err.statusCode = res.status >= 400 && res.status < 500 ? res.status : 400;
    throw err;
  }

  return json ?? { raw: text };
}

async function callMyntraPartnerApiRaw(connCtx, method, endpointPath) {
  const buildHeaders = (token) => ({
    access_token: token,
    "x-partner-store": "Myntra",
    ...(connCtx.mockingPartnerName
      ? { "mocking-partner-name": connCtx.mockingPartnerName }
      : {}),
  });

  const url = `${connCtx.gateway}${endpointPath}`;
  let res = await fetch(url, {
    method,
    headers: buildHeaders(connCtx.accessToken),
  });

  if (res.status === 401 && connCtx.refreshToken) {
    const newToken = await refreshMyntraToken(connCtx);
    connCtx.accessToken = newToken;
    res = await fetch(url, {
      method,
      headers: buildHeaders(newToken),
    });
  }

  const contentType = res.headers.get("content-type") || "application/octet-stream";
  const arrayBuffer = await res.arrayBuffer();
  const buffer = Buffer.from(arrayBuffer);

  if (!res.ok) {
    throw new Error(`Myntra document error (${res.status}): ${buffer.toString("utf8").slice(0, 200)}`);
  }

  if (contentType.includes("application/json") || contentType.includes("text/")) {
    const text = buffer.toString("utf8");
    try {
      const json = JSON.parse(text);
      const possibleBase64 =
        json?.data?.pdf ||
        json?.pdf ||
        json?.document ||
        json?.base64 ||
        json?.data?.document ||
        null;
      if (typeof possibleBase64 === "string" && possibleBase64.length > 50) {
        return { contentType: "application/pdf", base64: possibleBase64, json };
      }
      return { contentType, base64: null, json };
    } catch {
      return { contentType, base64: null, text };
    }
  }

  return {
    contentType,
    base64: buffer.toString("base64"),
  };
}

export const upsertMyntraOrderFromPayload = async (
  userId,
  marketplaceAccountId,
  payload,
  eventName = null
) => {
  const fields = extractOrderFields(payload);
  if (!fields.sellerOrderId) {
    throw new Error("Myntra order payload is missing sellerOrderId.");
  }

  const existingRow = await prisma.myntraOrder.findUnique({
    where: {
      userId_sellerOrderId: {
        userId,
        sellerOrderId: fields.sellerOrderId,
      },
    },
    select: { status: true, onHold: true, rawPayload: true },
  });

  const existingRaw =
    existingRow?.rawPayload && typeof existingRow.rawPayload === "object"
      ? existingRow.rawPayload
      : {};
  const mergedRawPayload = {
    ...(existingRaw.assignedTag ? { assignedTag: existingRaw.assignedTag } : {}),
    ...(Array.isArray(existingRaw.assignedTags)
      ? { assignedTags: existingRaw.assignedTags }
      : {}),
    ...(existingRaw.assignedTagLoopId
      ? { assignedTagLoopId: existingRaw.assignedTagLoopId }
      : {}),
    ...(typeof existingRaw.tagLoopRequired === "boolean"
      ? { tagLoopRequired: existingRaw.tagLoopRequired }
      : {}),
    ...(payload && typeof payload === "object" ? payload : {}),
  };

  // Never downgrade an order that was already moved to PICKING or TRANSIT back to OPEN
  const statusRank = { OPEN: 1, PRIORITY: 1, PICKING: 2, TRANSIT: 3 };
  let resolvedStatus = fields.status;
  if (
    existingRow &&
    !fields.onHold &&
    (statusRank[existingRow.status] || 0) > (statusRank[fields.status] || 0)
  ) {
    resolvedStatus = existingRow.status;
  }

  const record = await prisma.myntraOrder.upsert({
    where: {
      userId_sellerOrderId: {
        userId,
        sellerOrderId: fields.sellerOrderId,
      },
    },
    update: {
      ...(marketplaceAccountId ? { marketplaceAccountId } : {}),
      ...(fields.packetId ? { packetId: fields.packetId } : {}),
      ...(fields.trackingNumber ? { trackingNumber: fields.trackingNumber } : {}),
      warehouse: fields.warehouse,
      sku: fields.sku,
      ...(fields.orderLineIds ? { orderLineIds: fields.orderLineIds } : {}),
      itemsCount: fields.itemsCount,
      quantity: fields.quantity,
      status: resolvedStatus,
      onHold: fields.onHold,
      rawPayload: mergedRawPayload,
      ...(eventName ? { lastWebhookEvent: eventName } : {}),
    },
    create: {
      userId,
      marketplaceAccountId: marketplaceAccountId || null,
      sellerOrderId: fields.sellerOrderId,
      packetId: fields.packetId,
      trackingNumber: fields.trackingNumber,
      warehouse: fields.warehouse,
      sku: fields.sku,
      orderLineIds: fields.orderLineIds,
      itemsCount: fields.itemsCount,
      quantity: fields.quantity,
      status: fields.status,
      onHold: fields.onHold,
      orderedOn: fields.orderedOn,
      rawPayload: mergedRawPayload,
      lastWebhookEvent: eventName,
    },
  });

  return record;
};

export const fetchMyntraOrderByIdService = async (
  userId,
  sellerOrderId,
  marketplaceAccountId = null
) => {
  const cleanId = String(sellerOrderId || "").trim();
  if (!cleanId) {
    throw new Error("sellerOrderId is required.");
  }

  const connCtx = await getValidMyntraConnection(userId, marketplaceAccountId);
  const data = await callMyntraPartnerApi(
    connCtx,
    "GET",
    `/partner/v4/order/${encodeURIComponent(cleanId)}`
  );

  const payload = data?.sellerOrderId ? data : { sellerOrderId: cleanId, ...data };
  return upsertMyntraOrderFromPayload(
    userId,
    connCtx.account.id,
    payload,
    "FETCH_BY_ORDER_ID"
  );
};

export const fetchMyntraOrderByPacketIdService = async (
  userId,
  packetId,
  marketplaceAccountId = null
) => {
  const cleanPacket = String(packetId || "").trim();
  if (!cleanPacket) {
    throw new Error("packetId is required.");
  }

  const connCtx = await getValidMyntraConnection(userId, marketplaceAccountId);
  const data = await callMyntraPartnerApi(
    connCtx,
    "GET",
    `/partner/v4/packet/${encodeURIComponent(cleanPacket)}`
  );

  const payload = data?.packetId ? data : { packetId: cleanPacket, ...data };
  return upsertMyntraOrderFromPayload(
    userId,
    connCtx.account.id,
    payload,
    "FETCH_BY_PACKET_ID"
  );
};

export const triggerMyntraMockOrderService = async (
  userId,
  {
    skus = ["SKU1", "SKU2"],
    warehouse = "WH1",
    webhookUrl,
    webhookHeaders = {},
    processingTime = 10,
    marketplaceAccountId = null,
    tagLoopRequired,
  }
) => {
  const connCtx = await getValidMyntraConnection(userId, marketplaceAccountId);

  const resolvedWebhookUrl =
    webhookUrl ||
    process.env.MYNTRA_WEBHOOK_URL ||
    `${getMyntraWebhookBaseUrl()}/api/v1/myntra-orders/webhooks/order-create?userId=${encodeURIComponent(userId)}`;

  const headersObj = {
    "content-type": "application/json",
    ...(process.env.MYNTRA_WEBHOOK_API_KEY
      ? { "x-api-key": process.env.MYNTRA_WEBHOOK_API_KEY }
      : {}),
    ...webhookHeaders,
  };

  const mockRes = await callMyntraPartnerApi(
    connCtx,
    "POST",
    "/storefront/v4/mock/order",
    {
      endpoint: {
        url: resolvedWebhookUrl,
        headers: headersObj,
        method: "POST",
      },
      processingTime,
      skus,
      warehouse,
    },
    { ppmp: "true" }
  );

  const sellerOrderId = String(
    mockRes?.sellerOrderId || mockRes?.data?.sellerOrderId || ""
  ).trim();

  if (sellerOrderId) {
    let saved = null;
    try {
      saved = await fetchMyntraOrderByIdService(
        userId,
        sellerOrderId,
        connCtx.account.id
      );
    } catch {
      saved = await upsertMyntraOrderFromPayload(
        userId,
        connCtx.account.id,
        {
          sellerOrderId,
          warehouse,
          skus,
          status: "OPEN",
          mockResponse: mockRes,
          ...(typeof tagLoopRequired === "boolean" ? { tagLoopRequired } : {}),
        },
        "MOCK_ORDER_CREATE"
      );
    }

    if (saved && typeof tagLoopRequired === "boolean") {
      const prevRaw =
        saved.rawPayload && typeof saved.rawPayload === "object"
          ? saved.rawPayload
          : {};
      saved = await prisma.myntraOrder.update({
        where: { id: saved.id },
        data: {
          rawPayload: {
            ...prevRaw,
            tagLoopRequired,
          },
        },
      });
    }

    return { mockResponse: mockRes, order: saved };
  }

  return { mockResponse: mockRes, order: null };
};

export const listMyntraOrdersService = async (
  userId,
  { search = "", status = "", sellerOrderId = "", page = 1, limit = 20 } = {}
) => {
  const cleanSellerOrderId = String(sellerOrderId || "").trim();
  if (cleanSellerOrderId) {
    const liveOrder = await fetchMyntraOrderByIdService(userId, cleanSellerOrderId);
    return {
      orders: liveOrder ? [liveOrder] : [],
      total: liveOrder ? 1 : 0,
      page: 1,
      limit: 1,
      totalPages: 1,
    };
  }

  const safePage = Math.max(1, Number(page) || 1);
  const safeLimit = Math.min(100, Math.max(1, Number(limit) || 20));
  const cleanSearch = String(search || "").trim();
  const cleanStatus = String(status || "").trim().toUpperCase();

  const where = {
    userId,
    ...(cleanStatus && cleanStatus !== "ALL" ? { status: cleanStatus } : {}),
    ...(cleanSearch
      ? {
          OR: [
            { sellerOrderId: { contains: cleanSearch, mode: "insensitive" } },
            { sku: { contains: cleanSearch, mode: "insensitive" } },
            { warehouse: { contains: cleanSearch, mode: "insensitive" } },
            { packetId: { contains: cleanSearch, mode: "insensitive" } },
          ],
        }
      : {}),
  };

  const [storedOrders, total] = await Promise.all([
    prisma.myntraOrder.findMany({
      where,
      orderBy: { orderedOn: "desc" },
      skip: (safePage - 1) * safeLimit,
      take: safeLimit,
    }),
    prisma.myntraOrder.count({ where }),
  ]);

  let orders = storedOrders;
  if (storedOrders.length > 0) {
    try {
      const connCtx = await getValidMyntraConnection(userId);
      orders = await Promise.all(
        storedOrders.map(async (row) => {
          try {
            const data = await callMyntraPartnerApi(
              connCtx,
              "GET",
              `/partner/v4/order/${encodeURIComponent(row.sellerOrderId)}`
            );
            const payload = data?.sellerOrderId
              ? data
              : { sellerOrderId: row.sellerOrderId, ...data };
            return await upsertMyntraOrderFromPayload(
              userId,
              connCtx.account.id,
              payload,
              "LIVE_MYNTRA_API"
            );
          } catch {
            return row;
          }
        })
      );
    } catch {
      // No connected Myntra account or token unavailable; return stored rows
    }
  }

  return {
    orders: orders.map((row) => ({
      ...row,
      tagLoopRequired: isOrderTagLoopRequired(row.rawPayload),
    })),
    total,
    page: safePage,
    limit: safeLimit,
    totalPages: Math.max(1, Math.ceil(total / safeLimit)),
  };
};

async function resolveWebhookTargetAccount(payload, queryUserId = null) {
  if (queryUserId) {
    const acc = await prisma.marketplaceAccount.findFirst({
      where: {
        userId: String(queryUserId),
        marketplace: { marketplaceCode: "MYNTRA" },
        isActive: true,
      },
    });
    return { userId: String(queryUserId), marketplaceAccountId: acc?.id || null };
  }

  const merchantId = String(
    payload?.merchant_id || payload?.merchantId || payload?.sellerCode || ""
  ).trim();

  if (merchantId) {
    const acc = await prisma.marketplaceAccount.findFirst({
      where: {
        sellerCode: merchantId,
        marketplace: { marketplaceCode: "MYNTRA" },
        isActive: true,
      },
    });
    if (acc) {
      return { userId: acc.userId, marketplaceAccountId: acc.id };
    }
  }

  const fallbackAcc = await prisma.marketplaceAccount.findFirst({
    where: {
      connectionStatus: "CONNECTED",
      marketplace: { marketplaceCode: "MYNTRA" },
      isActive: true,
    },
    orderBy: { updatedAt: "desc" },
  });

  return fallbackAcc
    ? { userId: fallbackAcc.userId, marketplaceAccountId: fallbackAcc.id }
    : null;
}

export const handleMyntraWebhookService = async (
  eventType,
  payload,
  queryUserId = null
) => {
  const target = await resolveWebhookTargetAccount(payload, queryUserId);
  if (!target) {
    return { stored: false, reason: "No matching connected Myntra account found." };
  }

  const fields = extractOrderFields(payload);
  let savedOrder = null;

  if (fields.sellerOrderId) {
    const statusMap = {
      "order-create": "OPEN",
      shipped: "TRANSIT",
      delivered: "TRANSIT",
      "on-hold": "PRIORITY",
      "un-hold": "OPEN",
    };

    const overrideStatus = statusMap[eventType];
    const normalizedPayload = {
      ...payload,
      ...(overrideStatus ? { status: overrideStatus } : {}),
      ...(eventType === "on-hold" ? { onHold: true } : {}),
      ...(eventType === "un-hold" ? { onHold: false } : {}),
    };

    savedOrder = await upsertMyntraOrderFromPayload(
      target.userId,
      target.marketplaceAccountId,
      normalizedPayload,
      eventType
    );

    try {
      const socketEvent =
        eventType === "order-create"
          ? "myntra:orderReceived"
          : "myntra:orderUpdated";
      getIO().to(`user:${target.userId}`).emit(socketEvent, savedOrder);
    } catch {
      // Ignore if Socket.IO is not initialized
    }
  }

  return { stored: Boolean(savedOrder), eventType, order: savedOrder };
};

// ==================================================================================
// ==================== MYNTRA PPMP PARTNER FULFILLMENT APIS ========================
// ==================================================================================

export const acceptMyntraOrderService = async (
  userId,
  { sellerOrderId, warehouse = "WH1", orderLineEntries = [], eventTime, marketplaceAccountId = null }
) => {
  const connCtx = await getValidMyntraConnection(userId, marketplaceAccountId);
  const formattedTime =
    eventTime || new Date().toISOString().replace("T", " ").slice(0, 19);

  const data = await callMyntraPartnerApi(
    connCtx,
    "PUT",
    `/partner/v4/order/${encodeURIComponent(sellerOrderId)}/accept`,
    {
      eventTime: formattedTime,
      warehouse,
      orderLineEntries,
    }
  );

  await prisma.myntraOrder.updateMany({
    where: { userId, sellerOrderId: String(sellerOrderId) },
    data: { status: "PICKING" },
  });

  return data;
};

export const rejectMyntraOrderService = async (
  userId,
  { sellerOrderId, warehouse = "WH1", orderLineEntries = [], eventTime, marketplaceAccountId = null }
) => {
  const connCtx = await getValidMyntraConnection(userId, marketplaceAccountId);
  const formattedTime =
    eventTime || new Date().toISOString().replace("T", " ").slice(0, 19);

  return callMyntraPartnerApi(
    connCtx,
    "PUT",
    `/partner/v4/order/${encodeURIComponent(sellerOrderId)}/reject`,
    {
      eventTime: formattedTime,
      warehouse,
      orderLineEntries,
    }
  );
};

export const readyToDispatchMyntraOrderService = async (
  userId,
  { warehouse = "WH1", orderLineEntries = [], marketplaceAccountId = null }
) => {
  const connCtx = await getValidMyntraConnection(userId, marketplaceAccountId);
  const data = await callMyntraPartnerApi(
    connCtx,
    "PUT",
    "/partner/v4/order/readyToDispatch",
    {
      warehouse,
      orderLineEntries,
    }
  );

  const orderIds = Array.from(
    new Set(
      (orderLineEntries || [])
        .map((e) => String(e?.sellerOrderId || "").trim())
        .filter(Boolean)
    )
  );
  if (orderIds.length > 0) {
    await prisma.myntraOrder.updateMany({
      where: { userId, sellerOrderId: { in: orderIds } },
      data: { status: "PICKING" },
    });
  }

  return data;
};

export const readyToShipMyntraTrackingService = async (
  userId,
  { trackingNumber, marketplaceAccountId = null }
) => {
  const connCtx = await getValidMyntraConnection(userId, marketplaceAccountId);
  const data = await callMyntraPartnerApi(
    connCtx,
    "PUT",
    `/partner/v4/trackingNumber/${encodeURIComponent(trackingNumber)}/readyToShip`
  );

  await prisma.myntraOrder.updateMany({
    where: { userId, trackingNumber: String(trackingNumber) },
    data: { status: "TRANSIT" },
  });

  return data;
};

export const getMyntraInvoiceDetailsService = async (
  userId,
  { packetId, marketplaceAccountId = null }
) => {
  const connCtx = await getValidMyntraConnection(userId, marketplaceAccountId);
  return callMyntraPartnerApi(
    connCtx,
    "GET",
    `/partner/v4/packet/${encodeURIComponent(packetId)}/getInvoiceDetails`
  );
};

export const getMyntraPacketDocumentService = async (
  userId,
  { packetId, docType = "invoice", marketplaceAccountId = null }
) => {
  const connCtx = await getValidMyntraConnection(userId, marketplaceAccountId);
  const path =
    docType === "shippingLabel"
      ? `/partner/v4/packet/${encodeURIComponent(packetId)}/shippingLabel`
      : `/partner/v4/packet/${encodeURIComponent(packetId)}/getDocument?type=invoice`;
  return callMyntraPartnerApi(connCtx, "GET", path);
};

export const cancelMyntraOrderItemsService = async (
  userId,
  { sellerOrderId, items = [], marketplaceAccountId = null }
) => {
  const connCtx = await getValidMyntraConnection(userId, marketplaceAccountId);
  return callMyntraPartnerApi(
    connCtx,
    "PUT",
    `/partner/v4/order/${encodeURIComponent(sellerOrderId)}/cancelItems`,
    items
  );
};

export const searchMyntraInventoryService = async (
  userId,
  { skus = [], marketplaceAccountId = null }
) => {
  const connCtx = await getValidMyntraConnection(userId, marketplaceAccountId);
  return callMyntraPartnerApi(
    connCtx,
    "POST",
    "/partner/v4/inventory/search",
    skus
  );
};

export const updateMyntraInventoryService = async (
  userId,
  { entries = [], isAsync = false, marketplaceAccountId = null }
) => {
  const connCtx = await getValidMyntraConnection(userId, marketplaceAccountId);
  const endpoint = isAsync
    ? "/partner/v4/inventory/async/update"
    : "/partner/v4/inventory/update";
  return callMyntraPartnerApi(connCtx, "PUT", endpoint, entries);
};

export const registerMyntraFailureInventoryCallbackService = async (
  userId,
  { url = "", headers = {}, method = "POST", marketplaceAccountId = null }
) => {
  const connCtx = await getValidMyntraConnection(userId, marketplaceAccountId);
  return callMyntraPartnerApi(connCtx, "POST", "/failureinventory/update", {
    url,
    headers,
    method,
  });
};

export const overrideMyntraDiscountService = async (
  userId,
  {
    startDate,
    endDate,
    discountType = "FlatPercent",
    discountEntries = [],
    marketplaceAccountId = null,
  }
) => {
  const connCtx = await getValidMyntraConnection(userId, marketplaceAccountId);
  return callMyntraPartnerApi(connCtx, "PUT", "/partner/v4/discount/override", {
    startDate,
    endDate,
    discountType,
    discountEntries,
  });
};

export const updateMyntraExpiryService = async (
  userId,
  { entries = [], marketplaceAccountId = null }
) => {
  const connCtx = await getValidMyntraConnection(userId, marketplaceAccountId);
  return callMyntraPartnerApi(
    connCtx,
    "PUT",
    "/partner/v4/expiry/update",
    entries
  );
};

export const upsertMyntraSkusService = async (
  userId,
  { skus = [], marketplaceAccountId = null }
) => {
  const connCtx = await getValidMyntraConnection(userId, marketplaceAccountId);
  return callMyntraPartnerApi(connCtx, "PUT", "/sku", skus);
};

export const upsertMyntraWarehouseSkusService = async (
  userId,
  { warehouses = [], marketplaceAccountId = null }
) => {
  const connCtx = await getValidMyntraConnection(userId, marketplaceAccountId);
  return callMyntraPartnerApi(connCtx, "PUT", "/warehouse", warehouses);
};

export const triggerMyntraMockPacketEventService = async (
  userId,
  {
    packetId,
    action,
    endpoint,
    orderLineIds = [],
    marketplaceAccountId = null,
  }
) => {
  const allowedActions = ["shipped", "delivered", "lost"];
  if (!allowedActions.includes(action)) {
    throw new Error(`Unsupported packet mock action: ${action}`);
  }
  const connCtx = await getValidMyntraConnection(userId, marketplaceAccountId);
  const resolvedEndpoint = endpoint || {
    url: `${getMyntraWebhookBaseUrl()}/api/v1/myntra-orders/webhooks/${action}?userId=${encodeURIComponent(userId)}`,
    headers: { "content-type": "application/json" },
    method: "POST",
  };
  return callMyntraPartnerApi(
    connCtx,
    "PUT",
    `/storefront/v4/mock/packet/${encodeURIComponent(packetId)}/${action}`,
    {
      endpoint: resolvedEndpoint,
      orderLineIds,
    }
  );
};

export const triggerMyntraMockOrderEventService = async (
  userId,
  {
    sellerOrderId,
    action,
    endpoint,
    orderLineIds = [],
    marketplaceAccountId = null,
  }
) => {
  const allowedActions = ["itemCancellation", "onhold", "unhold", "assignmentUpdate"];
  if (!allowedActions.includes(action)) {
    throw new Error(`Unsupported order mock action: ${action}`);
  }
  const connCtx = await getValidMyntraConnection(userId, marketplaceAccountId);
  const webhookMap = {
    itemCancellation: "item-cancellation",
    onhold: "on-hold",
    unhold: "un-hold",
    assignmentUpdate: "assignment-update",
  };
  const resolvedEndpoint = endpoint || {
    url: `${getMyntraWebhookBaseUrl()}/api/v1/myntra-orders/webhooks/${webhookMap[action]}?userId=${encodeURIComponent(userId)}`,
    headers: { "content-type": "application/json" },
    method: "POST",
  };

  const body =
    action === "unhold" || action === "assignmentUpdate"
      ? resolvedEndpoint
      : { endpoint: resolvedEndpoint, orderLineIds };

  return callMyntraPartnerApi(
    connCtx,
    "PUT",
    `/storefront/v4/mock/order/${encodeURIComponent(sellerOrderId)}/${action}`,
    body
  );
};

export const triggerMyntraMockReturnService = async (
  userId,
  {
    type = "rtv",
    packetId,
    sellerOrderId,
    orderLineId,
    endpoint,
    marketplaceAccountId = null,
  }
) => {
  const connCtx = await getValidMyntraConnection(userId, marketplaceAccountId);
  const resolvedEndpoint = endpoint || {
    url: `${getMyntraWebhookBaseUrl()}/api/v1/myntra-orders/webhooks/${type === "rto" ? "rto-return" : "rtv-return"}?userId=${encodeURIComponent(userId)}`,
    headers: { "content-type": "application/json" },
    method: "POST",
  };

  if (type === "rto") {
    return callMyntraPartnerApi(
      connCtx,
      "POST",
      `/storefront/v4/mock/return/cou_${encodeURIComponent(packetId)}`,
      resolvedEndpoint
    );
  }

  return callMyntraPartnerApi(connCtx, "POST", "/storefront/v4/mock/return/", {
    endpoint: resolvedEndpoint,
    sellerOrderId,
    orderLineId,
  });
};

export const updateMyntraMockReturnService = async (
  userId,
  { returnKey, endpoint, marketplaceAccountId = null }
) => {
  const connCtx = await getValidMyntraConnection(userId, marketplaceAccountId);
  const resolvedEndpoint = endpoint || {
    url: "",
    headers: {},
    method: "POST",
  };
  return callMyntraPartnerApi(
    connCtx,
    "PUT",
    `/storefront/v4/mock/return/${encodeURIComponent(returnKey)}/update`,
    resolvedEndpoint
  );
};

export const updateMyntraOrdersStatusService = async (
  userId,
  { sellerOrderIds = [], targetStatus }
) => {
  const allowed = ["OPEN", "PRIORITY", "PICKING", "TRANSIT"];
  const cleanStatus = String(targetStatus || "").trim().toUpperCase();
  if (!allowed.includes(cleanStatus)) {
    throw new Error(`Invalid targetStatus: ${targetStatus}`);
  }

  const cleanIds = Array.from(
    new Set(
      (Array.isArray(sellerOrderIds) ? sellerOrderIds : [])
        .map((id) => String(id || "").trim())
        .filter(Boolean)
    )
  );
  if (cleanIds.length === 0) {
    return { updatedCount: 0, status: cleanStatus };
  }

  const existingOrders = await prisma.myntraOrder.findMany({
    where: { userId, sellerOrderId: { in: cleanIds } },
  });

  if (cleanStatus === "TRANSIT") {
    const connCtx = await getValidMyntraConnection(userId);
    for (const ord of existingOrders) {
      const lineEntries = Array.isArray(ord.orderLineIds)
        ? ord.orderLineIds
            .map((l) => ({
              orderLineId: l?.orderLineId || l?.id,
              sellerOrderId: ord.sellerOrderId,
            }))
            .filter((l) => l.orderLineId)
        : [];

      const resolvedWarehouse =
        (Array.isArray(ord.orderLineIds) && ord.orderLineIds[0]?.warehouse) ||
        ord.warehouse ||
        "WH1";

      if (!ord.packetId && lineEntries.length > 0) {
        await callMyntraPartnerApi(
          connCtx,
          "PUT",
          "/partner/v4/order/readyToDispatch",
          {
            warehouse: resolvedWarehouse,
            orderLineEntries: lineEntries,
          }
        );
      }
      if (ord.trackingNumber) {
        await callMyntraPartnerApi(
          connCtx,
          "PUT",
          `/partner/v4/trackingNumber/${encodeURIComponent(ord.trackingNumber)}/readyToShip`
        );
      }
    }
  }

  // Sync to Myntra Partner API strictly before updating DB
  if (cleanStatus === "PICKING") {
    const connCtx = await getValidMyntraConnection(userId);
    const formattedTime = new Date().toISOString().replace("T", " ").slice(0, 19);

    for (const ord of existingOrders) {
      const lineEntries = Array.isArray(ord.orderLineIds)
        ? ord.orderLineIds
            .map((l) => ({
              orderLineId: l?.orderLineId || l?.id,
              sellerOrderId: ord.sellerOrderId,
            }))
            .filter((l) => l.orderLineId)
        : [];

      const resolvedWarehouse =
        (Array.isArray(ord.orderLineIds) && ord.orderLineIds[0]?.warehouse) ||
        ord.warehouse ||
        "WH1";

      if (lineEntries.length > 0) {
        await callMyntraPartnerApi(
          connCtx,
          "PUT",
          `/partner/v4/order/${encodeURIComponent(ord.sellerOrderId)}/accept`,
          {
            eventTime: formattedTime,
            warehouse: resolvedWarehouse,
            orderLineEntries: lineEntries.map((l) => ({
              orderLineId: l.orderLineId,
            })),
          }
        );
      }
    }
  }

  const updateRes = await prisma.myntraOrder.updateMany({
    where: { userId, sellerOrderId: { in: cleanIds } },
    data: {
      status: cleanStatus,
      ...(cleanStatus === "PICKING" || cleanStatus === "TRANSIT"
        ? { onHold: false }
        : {}),
    },
  });

  return { updatedCount: updateRes.count, status: cleanStatus };
};

export const processMyntraPickingService = async (
  userId,
  { sellerOrderIds = [], tagLoopId = null }
) => {
  const cleanIds = Array.from(
    new Set(
      (Array.isArray(sellerOrderIds) ? sellerOrderIds : [])
        .map((id) => String(id || "").trim())
        .filter(Boolean)
    )
  );

  if (cleanIds.length === 0) {
    throw new Error("Please select at least one order to process.");
  }

  const connCtx = await getValidMyntraConnection(userId);

  const preOrders = await prisma.myntraOrder.findMany({
    where: { userId, sellerOrderId: { in: cleanIds } },
    orderBy: { orderedOn: "asc" },
  });

  if (preOrders.length === 0) {
    throw new Error("Selected orders were not found.");
  }

  const getRequiredTagCount = (ord) => {
    if (!isOrderTagLoopRequired(ord.rawPayload)) return 0;
    const qty = Number(ord.quantity);
    return Number.isFinite(qty) && qty > 0 ? Math.floor(qty) : 1;
  };

  const tagRequiredCount = preOrders.reduce(
    (sum, o) => sum + getRequiredTagCount(o),
    0
  );

  if (tagLoopId && tagRequiredCount > 0) {
    const availCount = await prisma.tag.count({
      where: {
        userId,
        loopId: String(tagLoopId),
        status: "AVAILABLE",
      },
    });
    if (availCount < tagRequiredCount) {
      throw new Error(
        `Not enough available tags in selected TagLoop (${availCount} available, ${tagRequiredCount} required).`
      );
    }
  }

  // Strict Myntra API sync: Accept + ReadyToDispatch + Refresh Packet/Tracking
  const myntraSyncedMap = new Map();
  for (const order of preOrders) {
    let packetId = order.packetId || null;
    let trackingNumber = order.trackingNumber || null;

    const rawLines = Array.isArray(order.orderLineIds) ? order.orderLineIds : [];
    const acceptLines = rawLines
      .filter((l) => {
        const lineId = l?.orderLineId || l?.id;
        const code = String(l?.status_code || "").toUpperCase();
        return lineId && (!code || code === "AP");
      })
      .map((l) => ({ orderLineId: l?.orderLineId || l?.id }));

    const rtdLines = rawLines
      .filter((l) => {
        const lineId = l?.orderLineId || l?.id;
        const code = String(l?.status_code || "").toUpperCase();
        return lineId && !packetId && code !== "PK" && code !== "SH";
      })
      .map((l) => ({
        orderLineId: l?.orderLineId || l?.id,
        sellerOrderId: order.sellerOrderId,
      }));

    const resolvedWarehouse =
      (rawLines.length > 0 && rawLines[0]?.warehouse) ||
      order.warehouse ||
      "WH1";

    if (acceptLines.length > 0) {
      const eventTime = new Date().toISOString().slice(0, 19).replace("T", " ");
      await callMyntraPartnerApi(
        connCtx,
        "PUT",
        `/partner/v4/order/${encodeURIComponent(order.sellerOrderId)}/accept`,
        {
          eventTime,
          warehouse: resolvedWarehouse,
          orderLineEntries: acceptLines,
        }
      );
    }

    if (rtdLines.length > 0) {
      await callMyntraPartnerApi(
        connCtx,
        "PUT",
        "/partner/v4/order/readyToDispatch",
        {
          warehouse: resolvedWarehouse,
          orderLineEntries: rtdLines,
        }
      );
    }

    if (!packetId) {
      const fresh = await callMyntraPartnerApi(
        connCtx,
        "GET",
        `/partner/v4/order/${encodeURIComponent(order.sellerOrderId)}`
      );
      const extracted = extractOrderFields(fresh);
      packetId = extracted.packetId || packetId;
      trackingNumber = extracted.trackingNumber || trackingNumber;
    }

    myntraSyncedMap.set(order.sellerOrderId, { packetId, trackingNumber });
  }

  const now = new Date();
  const assignedPairs = await prisma.$transaction(async (tx) => {
    const orders = await tx.myntraOrder.findMany({
      where: { userId, sellerOrderId: { in: cleanIds } },
      orderBy: { orderedOn: "asc" },
    });

    let availableTags = [];
    if (tagLoopId && tagRequiredCount > 0) {
      availableTags = await tx.tag.findMany({
        where: {
          userId,
          loopId: String(tagLoopId),
          status: "AVAILABLE",
        },
        orderBy: { tagNumber: "asc" },
        take: tagRequiredCount,
      });

      if (availableTags.length < tagRequiredCount) {
        throw new Error(
          `Not enough available tags in selected TagLoop (${availableTags.length} available, ${tagRequiredCount} required).`
        );
      }
    }

    const results = [];
    let tagIdx = 0;
    for (let i = 0; i < orders.length; i++) {
      const ord = orders[i];
      const needCount = getRequiredTagCount(ord);
      const orderTags =
        needCount > 0 ? availableTags.slice(tagIdx, tagIdx + needCount) : [];
      tagIdx += needCount;

      if (orderTags.length > 0) {
        await tx.tag.updateMany({
          where: { id: { in: orderTags.map((t) => t.id) } },
          data: {
            status: "USED",
            usedAt: now,
            orderId: ord.sellerOrderId,
          },
        });
      }

      const assignedTagList = orderTags.map((t) => t.tagNumber);
      const assignedTagStr = assignedTagList.join(", ");
      const synced = myntraSyncedMap.get(ord.sellerOrderId) || {};

      const prevRaw =
        ord.rawPayload && typeof ord.rawPayload === "object" ? ord.rawPayload : {};
      await tx.myntraOrder.update({
        where: { id: ord.id },
        data: {
          status: "PICKING",
          onHold: false,
          ...(synced.packetId ? { packetId: synced.packetId } : {}),
          ...(synced.trackingNumber ? { trackingNumber: synced.trackingNumber } : {}),
          rawPayload: {
            ...prevRaw,
            ...(assignedTagList.length > 0
              ? {
                  assignedTag: assignedTagStr,
                  assignedTags: assignedTagList,
                  assignedTagLoopId: tagLoopId,
                }
              : {}),
          },
        },
      });

      results.push({
        order: {
          ...ord,
          packetId: synced.packetId || ord.packetId || null,
          trackingNumber: synced.trackingNumber || ord.trackingNumber || null,
        },
        assignedTag:
          needCount > 0
            ? assignedTagStr || prevRaw.assignedTag || null
            : null,
      });
    }

    return results;
  });

  const processedOrders = await Promise.all(
    assignedPairs.map(async ({ order, assignedTag }) => {
      const packetId = order.packetId || null;
      const trackingNumber = order.trackingNumber || null;
      let invoiceDoc = null;
      let labelDoc = null;

      if (packetId) {
        const [invRes, lblRes] = await Promise.all([
          callMyntraPartnerApiRaw(
            connCtx,
            "GET",
            `/partner/v4/packet/${encodeURIComponent(packetId)}/getDocument?type=invoice`
          ).catch(() => null),
          callMyntraPartnerApiRaw(
            connCtx,
            "GET",
            `/partner/v4/packet/${encodeURIComponent(packetId)}/shippingLabel`
          ).catch(() => null),
        ]);
        invoiceDoc = invRes;
        labelDoc = lblRes;
      }

      return {
        sellerOrderId: order.sellerOrderId,
        sku: order.sku || "—",
        warehouse: order.warehouse || "WH1",
        quantity: order.quantity || 1,
        packetId,
        trackingNumber,
        assignedTag,
        invoiceDocument: invoiceDoc,
        shippingLabelDocument: labelDoc,
      };
    })
  );

  return {
    processedCount: processedOrders.length,
    processedOrders,
  };
};

export const fetchMyntraDocumentsService = async (
  userId,
  { sellerOrderIds = [] }
) => {
  const cleanIds = Array.from(
    new Set(
      (Array.isArray(sellerOrderIds) ? sellerOrderIds : [])
        .map((id) => String(id || "").trim())
        .filter(Boolean)
    )
  );

  if (cleanIds.length === 0) {
    throw new Error("No orders selected.");
  }

  const orders = await prisma.myntraOrder.findMany({
    where: { userId, sellerOrderId: { in: cleanIds } },
    orderBy: { orderedOn: "desc" },
  });

  if (orders.length === 0) {
    throw new Error("Selected orders were not found.");
  }

  const connCtx = await getValidMyntraConnection(userId);

  const results = await Promise.all(
    orders.map(async (order) => {
      let packetId = order.packetId || null;
      let trackingNumber = order.trackingNumber || null;

      if (!packetId) {
        try {
          const fresh = await callMyntraPartnerApi(
            connCtx,
            "GET",
            `/partner/v4/order/${encodeURIComponent(order.sellerOrderId)}`
          );
          const extracted = extractOrderFields(fresh);
          packetId = extracted.packetId || packetId;
          trackingNumber = extracted.trackingNumber || trackingNumber;
        } catch {
          // ignore
        }
      }

      let invoiceDoc = null;
      let labelDoc = null;

      if (packetId) {
        const [invRes, lblRes] = await Promise.all([
          callMyntraPartnerApiRaw(
            connCtx,
            "GET",
            `/partner/v4/packet/${encodeURIComponent(packetId)}/getDocument?type=invoice`
          ).catch(() => null),
          callMyntraPartnerApiRaw(
            connCtx,
            "GET",
            `/partner/v4/packet/${encodeURIComponent(packetId)}/shippingLabel`
          ).catch(() => null),
        ]);
        invoiceDoc = invRes;
        labelDoc = lblRes;
      }

      const raw =
        order.rawPayload && typeof order.rawPayload === "object"
          ? order.rawPayload
          : {};

      return {
        sellerOrderId: order.sellerOrderId,
        sku: order.sku || "—",
        warehouse: order.warehouse || "WH1",
        quantity: order.quantity || 1,
        packetId,
        trackingNumber,
        assignedTag: raw.assignedTag || null,
        invoiceDocument: invoiceDoc,
        shippingLabelDocument: labelDoc,
      };
    })
  );

  return { orders: results };
};
