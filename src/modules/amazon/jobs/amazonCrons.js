import cron from "node-cron";
import prisma from "../../../config/prisma.js";
import { dispatchAmazonSyncJob } from "./amazonQueue.js";
import { amazonLogger } from "../common/logger.js";
import { syncLinkedStores } from "../orders/vendorPoSync.js";
import { pollAcknowledgements } from "../orders/vendorAck.js";
import { pollInventory, runDailyInventory } from "../inventory/vendorInventory.js";
import { pollSales, runDailySales } from "../sales/vendorSales.js";

/**
 * Returns all active, connected Amazon accounts across all users.
 */
async function getConnectedAmazonAccounts() {
  const amazonMarketplace = await prisma.marketplace.findUnique({
    where: { marketplaceCode: "AMAZON" },
  });

  if (!amazonMarketplace) return [];

  return await prisma.marketplaceAccount.findMany({
    where: {
      marketplaceId: amazonMarketplace.id,
      isActive: true,
      connectionStatus: "CONNECTED",
      connection: {
        status: "CONNECTED",
        encryptedRefreshToken: { not: null },
      },
    },
    include: { connection: true },
  });
}

/**
 * Starts automated cron schedules for Amazon SP-API.
 */
export function startAmazonCrons() {
  // Finish manually requested reports even when automatic imports are disabled.
  cron.schedule("* * * * *", async () => {
    try { await pollInventory(); }
    catch { amazonLogger.error("Could not check Vendor inventory reports"); }
    try { await pollSales(); }
    catch { amazonLogger.error("Could not check Vendor sales reports"); }
  }, { noOverlap: true });
  if (process.env.AMAZON_SYNC_ENABLED === "false") {
    amazonLogger.info("Automated Amazon SP-API Crons are disabled via AMAZON_SYNC_ENABLED=false");
    return;
  }

  cron.schedule("15 9 * * *", async () => {
    try { await runDailyInventory(); }
    catch { amazonLogger.error("Could not schedule Vendor inventory reports"); }
    try { await runDailySales(); }
    catch { amazonLogger.error("Could not schedule Vendor sales reports"); }
  }, { timezone: "UTC", noOverlap: true });

  cron.schedule("*/5 * * * *", async () => {
    try { await pollAcknowledgements(); }
    catch { amazonLogger.error("Could not check Vendor acknowledgements"); }
  }, { noOverlap: true });

  cron.schedule("*/30 * * * *", async () => {
    try { await syncLinkedStores(); }
    catch { amazonLogger.error("Could not schedule Vendor PO imports"); }
  }, { noOverlap: true });

  // 1. Order Sync Cron (Default: every 15 minutes: "*/15 * * * *")
  const orderSchedule = process.env.AMAZON_ORDER_SYNC_INTERVAL || "*/15 * * * *";
  cron.schedule(orderSchedule, async () => {
    try {
      const accounts = await getConnectedAmazonAccounts();
      if (accounts.length === 0) return;

      amazonLogger.info(`[Cron] Triggering automatic order sync for ${accounts.length} Amazon seller account(s)`);
      for (const acc of accounts) {
        await dispatchAmazonSyncJob({
          type: "SYNC_ORDERS",
          marketplaceAccountId: acc.id,
          userId: acc.userId,
          options: { syncType: "INCREMENTAL" },
        });
      }
    } catch (err) {
      amazonLogger.error("[Cron] Order sync schedule error", { error: err.message });
    }
  });

  // 2. Inventory Sync Cron (Default: every 2 hours: "0 */2 * * *")
  const inventorySchedule = process.env.AMAZON_INVENTORY_SYNC_INTERVAL || "0 */2 * * *";
  cron.schedule(inventorySchedule, async () => {
    try {
      const accounts = await getConnectedAmazonAccounts();
      if (accounts.length === 0) return;

      amazonLogger.info(`[Cron] Triggering automatic inventory sync for ${accounts.length} Amazon seller account(s)`);
      for (const acc of accounts) {
        await dispatchAmazonSyncJob({
          type: "SYNC_INVENTORY",
          marketplaceAccountId: acc.id,
          userId: acc.userId,
        });
      }
    } catch (err) {
      amazonLogger.error("[Cron] Inventory sync schedule error", { error: err.message });
    }
  });

  // 3. Token Health Check Cron (Daily at 03:00 AM: "0 3 * * *")
  cron.schedule("0 3 * * *", async () => {
    try {
      const accounts = await getConnectedAmazonAccounts();
      for (const acc of accounts) {
        await dispatchAmazonSyncJob({
          type: "TOKEN_HEALTH",
          marketplaceAccountId: acc.id,
          userId: acc.userId,
        });
      }
    } catch (err) {
      amazonLogger.error("[Cron] Token health check error", { error: err.message });
    }
  });

  amazonLogger.info("Amazon SP-API scheduled cron jobs registered successfully");
}
