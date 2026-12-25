import {
  savePrintedAmazonOrders,
  getAmazonOrders,
  updatePackingScanStatusByAwb,
  updatePackingScanStatusById,
  updateAmazonOrderWrongPack,
  deleteExpiredAmazonOrders,
} from "../repositories/amazonOrder.repository.js";
import { updateBatchPrintedOrders } from "../repositories/amazonBatch.repository.js";
import {
  getDailySummary,
  getAllTimeSummary,
  syncDailySummaryForUserAndDate,
  lockEodSummaries,
  getIstDateString,
} from "../repositories/amazonDailySummary.repository.js";
import {
  getFlipkartDailySummary,
  getFlipkartAllTimeSummary,
} from "../repositories/flipkartDailySummary.repository.js";
import {
  syncOrderProcessTotal,
  getOrderProcessTotal,
  getOrderProcessAllTimeTotal,
  getOrderProcessDashboardAnalytics,
} from "../repositories/orderProcessTotal.repository.js";
import { getIO } from "../socket/socket.js";
import { syncOrderStockFromDefaultWarehouse } from "./omnichannelInventory.service.js";

export const savePrintedOrdersService = async (userId, orders, batchId, staffId = userId) => {
  if (!Array.isArray(orders) || orders.length === 0) {
    return { count: 0, orders: [] };
  }
  const batchStart = Date.now();
  const saved = await savePrintedAmazonOrders(userId, orders, batchId);

  if (saved.length > 0) {
    const newlyCreatedItems = saved
      .filter((o) => {
        const created = o.createdAt ? new Date(o.createdAt).getTime() : 0;
        const updated = o.updatedAt ? new Date(o.updatedAt).getTime() : 0;
        return created >= batchStart - 2000 && Math.abs(updated - created) < 2000;
      })
      .map((o) => ({
        sku: o.sku,
        asin: o.asin,
        quantity: Math.max(1, Number(o.quantity) || 1),
      }))
      .filter((i) => i.sku || i.asin);

    if (newlyCreatedItems.length > 0) {
      await syncOrderStockFromDefaultWarehouse({
        userId,
        items: newlyCreatedItems,
        mode: "DEDUCT",
      });
    }
  }

  if (batchId && saved.length) {
    await updateBatchPrintedOrders(userId, batchId, staffId);
  }

  // Sync today's daily summary after saving printed orders
  try {
    const todayStr = getIstDateString();
    await syncDailySummaryForUserAndDate(userId, todayStr);
    await syncOrderProcessTotal(userId, todayStr);
    const todaySummary = await getDailySummary(userId, todayStr);
    getIO()
      .to(`user:${userId}`)
      .emit("amazonDailySummaryUpdated", todaySummary);
    getIO()
      .to(`user:${userId}`)
      .emit("orderProcessSummaryUpdated", { userId, date: todayStr });
  } catch (e) {
    console.warn("Failed to sync daily summary after savePrintedOrders:", e);
  }

  if (saved.length > 0) {
    try {
      const payload = {
        userId,
        batchId,
        count: saved.length,
        awbs: saved.map((o) => o.awb),
        orders: saved,
      };
      getIO()
        .to(`user:${userId}`)
        .emit("amazonOrderPrinted", payload);
      console.log(`📡 [Socket] Emitted amazonOrderPrinted to user:${userId} (${saved.length} orders)`);
    } catch (e) {
      console.warn("Failed to emit amazonOrderPrinted socket event:", e);
    }
  }

  return { count: saved.length, orders: saved };
};

export const getAmazonOrdersService = async ({
  userId,
  search,
  packingScanStatus,
  date,
  page,
  limit,
  batchId,
}) => {
  return getAmazonOrders({
    userId,
    search,
    packingScanStatus,
    date,
    page: Number(page) || 1,
    limit: Number(limit) || 50,
    batchId,
  });
};

export const updatePackingScanStatusService = async ({
  userId,
  staffId = userId,
  id,
  awb,
  status = "SCANNED",
}) => {
  let updated = null;
  if (id) {
    updated = await updatePackingScanStatusById(userId, id, status, staffId);
  } else if (awb) {
    updated = await updatePackingScanStatusByAwb(userId, awb, status, staffId);
  } else {
    throw new Error("Either id or awb is required to update packing scan status");
  }

  if (updated && !updated.alreadyScanned) {
    // Sync daily summary for the order's date
    try {
      const orderDateStr = updated.createdAt
        ? getIstDateString(updated.createdAt)
        : getIstDateString();
      await syncDailySummaryForUserAndDate(userId, orderDateStr);
      await syncOrderProcessTotal(userId, orderDateStr);
      const summary = await getDailySummary(userId, orderDateStr);
      getIO()
        .to(`user:${userId}`)
        .emit("amazonDailySummaryUpdated", summary);
      getIO()
        .to(`user:${userId}`)
        .emit("orderProcessSummaryUpdated", { userId, date: orderDateStr });
    } catch (e) {
      console.warn("Failed to sync daily summary after scan status update:", e);
    }

    try {
      getIO()
        .to(`user:${userId}`)
        .emit("amazonOrderStatusUpdated", {
          userId,
          id: updated.id,
          awb: updated.awb,
          orderId: updated.orderId,
          packingScanStatus: updated.packingScanStatus,
          order: updated,
        });
      console.log(`📡 [Socket] Emitted amazonOrderStatusUpdated to user:${userId} (AWB: ${updated.awb}, status: ${updated.packingScanStatus})`);
    } catch (e) {
      console.warn("Failed to emit amazonOrderStatusUpdated socket event:", e);
    }
  }

  return updated;
};

export const updateWrongPackService = async ({
  userId,
  id,
  orderId,
  awb,
  wrongPack,
  batchId,
}) => {
  const result = await updateAmazonOrderWrongPack({
    userId,
    id,
    orderId,
    awb,
    wrongPack,
    batchId,
  });

  try {
    getIO().emit("amazonWrongPackUpdated", {
      userId,
      id: result.id,
      orderId: result.orderId,
      awb: result.awb,
      wrongPack: result.wrongPack,
      batchId: result.batchId,
    });
  } catch (e) {
    console.warn("Failed to emit amazonWrongPackUpdated socket event:", e);
  }

  return result;
};

export const deleteExpiredOrdersService = async () => {
  try {
    await lockEodSummaries();
  } catch (e) {
    console.error("Failed to lock EOD summaries before deletion:", e);
  }
  return deleteExpiredAmazonOrders();
};

export const getDailySummaryService = async (userId, date, channel = "all") => {
  if (date) {
    return getOrderProcessTotal(userId, date, channel);
  }
  return getOrderProcessAllTimeTotal(userId, channel);
};

export const getDashboardAnalyticsService = async (userId, date, channel = "all") => {
  return getOrderProcessDashboardAnalytics(userId, date, channel);
};

