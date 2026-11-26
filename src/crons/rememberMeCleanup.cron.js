import cron from "node-cron";
import { deleteExpiredAndRevokedAuthRecords } from "../repositories/rememberMe.repository.js";
import { REMEMBER_ME_CONFIG } from "../config/rememberMe.config.js";

// Daily cleanup at 03:00 AM server time for expired and revoked persistent tokens & sessions
cron.schedule("0 3 * * *", async () => {
  try {
    const result = await deleteExpiredAndRevokedAuthRecords(
      REMEMBER_ME_CONFIG.CLEANUP_RETENTION_DAYS
    );
    console.log(
      `[RememberMeCleanup] Purged ${result.deletedTokens} tokens and ${result.deletedSessions} sessions`
    );
  } catch (err) {
    console.error("[RememberMeCleanup] Cron failed:", err?.message || err);
  }
});
