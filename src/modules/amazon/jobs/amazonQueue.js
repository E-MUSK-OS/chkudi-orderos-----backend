import { Queue, Worker } from "bullmq";
import net from "net";
import { syncAmazonOrders } from "../orders/amazonOrderSync.service.js";
import { syncAmazonInventory } from "../inventory/amazonInventorySync.service.js";
import { syncAmazonProducts } from "../products/amazonProductSync.service.js";
import { getLwaAccessToken } from "../client/spApiClient.js";
import { amazonLogger } from "../common/logger.js";
import prisma from "../../../config/prisma.js";

const REDIS_HOST = process.env.REDIS_HOST || "127.0.0.1";
const REDIS_PORT = Number(process.env.REDIS_PORT) || 6379;
const REDIS_PASSWORD = process.env.REDIS_PASSWORD || undefined;

const connection = {
  host: REDIS_HOST,
  port: REDIS_PORT,
  password: REDIS_PASSWORD,
  maxRetriesPerRequest: null,
};

let amazonSyncQueue = null;
let amazonWorker = null;
let isQueueInitialized = false;

/**
 * Checks if Redis server is reachable on the configured host and port.
 */
function probeRedisConnection(host, port, timeoutMs = 1500) {
  return new Promise((resolve) => {
    const socket = new net.Socket();
    let isSettled = false;

    socket.setTimeout(timeoutMs);

    socket.on("connect", () => {
      if (!isSettled) {
        isSettled = true;
        socket.destroy();
        resolve(true);
      }
    });

    socket.on("timeout", () => {
      if (!isSettled) {
        isSettled = true;
        socket.destroy();
        resolve(false);
      }
    });

    socket.on("error", () => {
      if (!isSettled) {
        isSettled = true;
        socket.destroy();
        resolve(false);
      }
    });

    try {
      socket.connect(port, host);
    } catch {
      resolve(false);
    }
  });
}

/**
 * Initializes BullMQ queue and worker if Redis is reachable.
 */
export async function initAmazonQueue() {
  if (isQueueInitialized) return;

  if (process.env.AMAZON_SYNC_ENABLED === "false") {
    amazonLogger.info("Amazon Sync Queue is disabled by AMAZON_SYNC_ENABLED=false");
    return;
  }

  const isRedisOnline = await probeRedisConnection(REDIS_HOST, REDIS_PORT, 1500);
  if (!isRedisOnline) {
    amazonLogger.info(
      `Redis is not running on ${REDIS_HOST}:${REDIS_PORT}. Background sync will run in safe in-process fallback mode.`
    );
    return;
  }

  try {
    amazonSyncQueue = new Queue("amazon-sync-queue", {
      connection,
      defaultJobOptions: {
        attempts: 3,
        backoff: {
          type: "exponential",
          delay: 5000,
        },
        removeOnComplete: 100,
        removeOnFail: 200,
      },
    });

    amazonSyncQueue.on("error", (err) => {
      amazonLogger.warn("BullMQ Queue connection error", { error: err.message });
    });

    amazonWorker = new Worker(
      "amazon-sync-queue",
      async (job) => {
        const { type, marketplaceAccountId, userId, options = {} } = job.data;
        amazonLogger.info(`Processing BullMQ job ${job.id} [${type}] for account ${marketplaceAccountId}`);

        if (type === "SYNC_ORDERS") {
          return await syncAmazonOrders({
            marketplaceAccountId,
            userId,
            syncType: options.syncType || "INCREMENTAL",
            lookbackDays: options.lookbackDays || 2,
            triggeredBy: "BULLMQ_QUEUE",
          });
        }

        if (type === "SYNC_INVENTORY") {
          return await syncAmazonInventory({
            marketplaceAccountId,
            userId,
            triggeredBy: "BULLMQ_QUEUE",
          });
        }

        if (type === "SYNC_PRODUCTS") {
          return await syncAmazonProducts({
            marketplaceAccountId,
            userId,
            asins: options.asins || [],
            triggeredBy: "BULLMQ_QUEUE",
          });
        }

        if (type === "TOKEN_HEALTH") {
          await getLwaAccessToken(marketplaceAccountId);
          return { healthy: true };
        }

        throw new Error(`Unknown job type: ${type}`);
      },
      {
        connection,
        concurrency: 2, // Limit concurrent SP-API jobs to respect rate limits
      }
    );

    amazonWorker.on("completed", (job) => {
      amazonLogger.info(`BullMQ Job ${job.id} completed successfully`);
    });

    amazonWorker.on("failed", (job, err) => {
      amazonLogger.error(`BullMQ Job ${job?.id} failed`, { error: err.message });
    });

    amazonWorker.on("error", (err) => {
      amazonLogger.warn("BullMQ Worker connection error", { error: err.message });
    });

    isQueueInitialized = true;
    amazonLogger.info("BullMQ Amazon Sync Queue and Worker initialized");
  } catch (error) {
    amazonLogger.warn("Redis is not accessible. BullMQ queue bypassed; falling back to in-process sync.", {
      error: error.message,
    });
  }
}

/**
 * Dispatches a sync job. Uses BullMQ if available; otherwise runs async in-process.
 */
export async function dispatchAmazonSyncJob({ type, marketplaceAccountId, userId, options = {} }) {
  if (amazonSyncQueue && isQueueInitialized) {
    try {
      const jobId = `${type}_${marketplaceAccountId}_${Date.now()}`;
      await amazonSyncQueue.add(
        type,
        { type, marketplaceAccountId, userId, options },
        { jobId }
      );
      return { queued: true, jobId };
    } catch (e) {
      amazonLogger.warn("Failed to push job to BullMQ, falling back to direct execution", { error: e.message });
    }
  }

  // Fallback: asynchronous in-process execution without blocking HTTP request
  setImmediate(async () => {
    try {
      if (type === "SYNC_ORDERS") {
        await syncAmazonOrders({
          marketplaceAccountId,
          userId,
          syncType: options.syncType || "INCREMENTAL",
          lookbackDays: options.lookbackDays || 2,
          triggeredBy: "DIRECT_FALLBACK",
        });
      } else if (type === "SYNC_INVENTORY") {
        await syncAmazonInventory({
          marketplaceAccountId,
          userId,
          triggeredBy: "DIRECT_FALLBACK",
        });
      } else if (type === "SYNC_PRODUCTS") {
        await syncAmazonProducts({
          marketplaceAccountId,
          userId,
          asins: options.asins || [],
          triggeredBy: "DIRECT_FALLBACK",
        });
      }
    } catch (err) {
      amazonLogger.error(`In-process sync job ${type} failed`, { error: err.message });
    }
  });

  return { queued: false, mode: "in-process" };
}
