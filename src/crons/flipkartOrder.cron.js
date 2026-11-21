import cron from "node-cron";
import { deleteExpiredBatchesService } from "../services/flipkartBatch.service.js";
import { deleteExpiredFlipkartOrders } from "../repositories/flipkartOrder.repository.js";

/**
 * Cleanup Flipkart orders and processed batches older than 7 days (or expired at 6:00 PM).
 * Runs every hour on the hour (including 18:00 / 6:00 PM).
 */
cron.schedule("0 * * * *", async () => {
  try {
    // 1. Cleanup individual printed scan orders older than 7 days
    const orderResult = await deleteExpiredFlipkartOrders();
    if (orderResult && orderResult.count > 0) {
      console.log(
        `[FlipkartOrder Cleanup] Deleted ${orderResult.count} expired Flipkart order(s) older than 7 days.`
      );
    }

    // 2. Cleanup expired batches and disk files (expired at 6:00 PM on 7th day)
    const batchResult = await deleteExpiredBatchesService();
    if (batchResult && batchResult.count > 0) {
      console.log(
        `[FlipkartBatch Cleanup] Deleted ${batchResult.count} expired Flipkart batch(es) and files.`
      );
    }
  } catch (error) {
    console.error("[Flipkart Cleanup Error]:", error);
  }
});
