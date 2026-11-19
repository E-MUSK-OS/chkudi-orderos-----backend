import cron from "node-cron";
import { deleteExpiredBatchesService } from "../services/flipcartBatch.service.js";
import { deleteExpiredFlipcartOrders } from "../repositories/flipcartOrder.repository.js";

/**
 * Cleanup Flipkart orders and processed batches older than 7 days (or expired at 6:00 PM).
 * Runs every hour on the hour (including 18:00 / 6:00 PM).
 */
cron.schedule("0 * * * *", async () => {
  try {
    // 1. Cleanup individual printed scan orders older than 7 days
    const orderResult = await deleteExpiredFlipcartOrders();
    if (orderResult && orderResult.count > 0) {
      console.log(
        `[FlipcartOrder Cleanup] Deleted ${orderResult.count} expired Flipkart order(s) older than 7 days.`
      );
    }

    // 2. Cleanup expired batches and disk files (expired at 6:00 PM on 7th day)
    const batchResult = await deleteExpiredBatchesService();
    if (batchResult && batchResult.count > 0) {
      console.log(
        `[FlipcartBatch Cleanup] Deleted ${batchResult.count} expired Flipkart batch(es) and files.`
      );
    }
  } catch (error) {
    console.error("[Flipcart Cleanup Error]:", error);
  }
});
