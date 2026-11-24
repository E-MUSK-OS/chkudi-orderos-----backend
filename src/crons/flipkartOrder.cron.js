import cron from "node-cron";
import { deleteExpiredBatchesService } from "../services/flipkartBatch.service.js";
import { deleteExpiredFlipkartOrders } from "../repositories/flipkartOrder.repository.js";
import { lockFlipkartEodSummaries } from "../repositories/flipkartDailySummary.repository.js";
import { lockOrderProcessEodSummaries } from "../repositories/orderProcessTotal.repository.js";

/**
 * End-of-Day (EOD) snapshot: Runs every day at 11:59 PM (23:59) IST.
 * Locks Flipkart closing total, scanned, and pending counts permanently into database.
 */
cron.schedule(
  "59 23 * * *",
  async () => {
    try {
      console.log("[Flipkart EOD Cron] Starting End-of-Day snapshot for Flipkart orders...");
      const result = await lockFlipkartEodSummaries();
      await lockOrderProcessEodSummaries(result.date);
      console.log(
        `[Flipkart EOD Cron] Successfully locked EOD summary for ${result.lockedCount} user(s) on ${result.date}`
      );
    } catch (error) {
      console.error("[Flipkart EOD Cron Error]:", error);
    }
  },
  { timezone: "Asia/Kolkata" }
);

/**
 * Cleanup Flipkart orders and processed batches older than 7 days (or expired at 6:00 PM).
 * Runs every hour on the hour (including 18:00 / 6:00 PM).
 */
cron.schedule("0 * * * *", async () => {
  try {
    // 1. Snapshot all active orders before cleanup to guarantee 0 data loss
    try {
      await lockFlipkartEodSummaries();
    } catch (e) {
      console.error("[Flipkart Cleanup] Failed to snapshot active orders before deletion:", e);
    }

    // 2. Cleanup individual printed scan orders older than 7 days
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
