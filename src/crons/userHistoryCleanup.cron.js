import cron from "node-cron";
import { deleteExpiredUserHistoryService } from "../services/userHistory.service.js";

const DRY_RUN_ONLY = false;

export async function runUserHistoryCleanup({ dryRun = DRY_RUN_ONLY } = {}) {
  try {
    const result = await deleteExpiredUserHistoryService({ dryRun });
    const count = result?.count || 0;
    if (dryRun) {
      console.log(
        `[UserHistory Cleanup - DRY RUN] Would delete ${count} expired activity log(s) (7th day 6:00 PM IST).`
      );
    } else {
      console.log(
        `[UserHistory Cleanup] Deleted ${count} expired activity log(s) (7th day 6:00 PM IST).`
      );
    }
    return result;
  } catch (err) {
    console.error("[UserHistory Cleanup Error]:", err?.message || err);
    return { count: 0, error: err?.message };
  }
}

/**
 * Cleanup UserActivityLog entries expired at 6:00 PM IST on the 7th day.
 * Isolated strictly to UserActivityLog (does not touch Amazon or Flipkart tables).
 */
export const userHistoryCleanupTask = cron.schedule(
  "0 18 * * *",
  () => runUserHistoryCleanup({ dryRun: DRY_RUN_ONLY }),
  { timezone: "Asia/Kolkata" }
);
