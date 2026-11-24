import cron from "node-cron";
import { deleteExpiredOrdersService } from "../services/amazonOrder.service.js";
import { deleteExpiredBatchesService } from "../services/amazonBatch.service.js";
import { lockEodSummaries } from "../repositories/amazonDailySummary.repository.js";
import { lockOrderProcessEodSummaries } from "../repositories/orderProcessTotal.repository.js";

/**
 * End-of-Day (EOD) snapshot: Runs every day at 11:59 PM (23:59) IST.
 * Locks today's total, scanned, and pending counts permanently into amazon_daily_order_summaries.
 */
cron.schedule(
  "59 23 * * *",
  async () => {
    try {
      console.log("[EOD Cron] Starting End-of-Day snapshot for Amazon orders...");
      const result = await lockEodSummaries();
      await lockOrderProcessEodSummaries(result.date);
      console.log(`[EOD Cron] Successfully locked EOD summary for ${result.lockedCount} user(s) on ${result.date}`);
    } catch (error) {
      console.error("[EOD Cron Error]:", error);
    }
  },
  { timezone: "Asia/Kolkata" }
);

/**
 * Cleanup Amazon orders and processed batches older than 7 days (or expired at 6:00 PM).
 * Runs every hour on the hour (including 18:00 / 6:00 PM).
 */
cron.schedule("0 * * * *", async () => {
  try {
    // 1. Cleanup individual printed scan orders older than 7 days
    const orderResult = await deleteExpiredOrdersService();
    if (orderResult && orderResult.count > 0) {
      console.log(`[AmazonOrder Cleanup] Deleted ${orderResult.count} expired Amazon order(s) older than 7 days.`);
    }

    // 2. Cleanup expired batches and disk files (expired at 6:00 PM on 7th day)
    const batchResult = await deleteExpiredBatchesService();
    if (batchResult && batchResult.count > 0) {
      console.log(`[AmazonBatch Cleanup] Deleted ${batchResult.count} expired Amazon batch(es) and files.`);
    }
  } catch (error) {
    console.error("[Amazon Cleanup Error]:", error);
  }
});
