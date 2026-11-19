import axios from "axios";
import prisma from "../../../config/prisma.js";
import { amazonLogger } from "../common/logger.js";
import { syncAmazonOrders } from "../orders/amazonOrderSync.service.js";
import { syncAmazonInventory } from "../inventory/amazonInventorySync.service.js";

/**
 * Handles incoming Amazon SNS / SP-API Webhook notification.
 * Safe, idempotent, and handles SNS Subscription Confirmation.
 */
export async function processAmazonWebhookNotification(rawBody, headers = {}) {
  let body = rawBody;
  if (typeof body === "string") {
    try {
      body = JSON.parse(body);
    } catch {
      // Body is not JSON
    }
  }

  // 1. Handle AWS SNS SubscriptionConfirmation
  if (body.Type === "SubscriptionConfirmation" && body.SubscribeURL) {
    amazonLogger.info("Confirming AWS SNS subscription", { subscribeUrl: body.SubscribeURL });
    await axios.get(body.SubscribeURL, { timeout: 10000 });
    return { status: "CONFIRMED", message: "SNS Subscription confirmed successfully." };
  }

  // 2. Parse Notification Message
  let message = body.Message || body;
  if (typeof message === "string") {
    try {
      message = JSON.parse(message);
    } catch {
      // Raw string message
    }
  }

  const notificationType = message.notificationType || body.Type || "UNKNOWN";
  const notificationId = message.notificationId || body.MessageId || `evt-${Date.now()}-${Math.random().toString(36).substring(7)}`;
  const sellerId = message.payload?.sellerId || message.sellerId;

  // 3. Find matching seller account if sellerId is present
  let account = null;
  if (sellerId) {
    account = await prisma.marketplaceAccount.findFirst({
      where: {
        OR: [{ sellerCode: sellerId }, { amazonSellerId: sellerId }],
      },
    });
  }

  // 4. Idempotency check: record event in DB
  let webhookEvent;
  try {
    webhookEvent = await prisma.amazonWebhookEvent.create({
      data: {
        notificationId,
        notificationType,
        payload: message,
        userId: account?.userId || null,
        marketplaceAccountId: account?.id || null,
        status: "RECEIVED",
      },
    });
  } catch (dbErr) {
    if (dbErr.code === "P2002") {
      // Duplicate event already received
      amazonLogger.info("Duplicate webhook event ignored", { notificationId });
      return { status: "DUPLICATE", message: "Event already processed." };
    }
    throw dbErr;
  }

  // 5. Dispatch based on event type
  try {
    if (account) {
      if (notificationType === "ORDER_CHANGE") {
        amazonLogger.info(`ORDER_CHANGE notification received for seller ${sellerId}. Triggering sync.`);
        await syncAmazonOrders({
          marketplaceAccountId: account.id,
          userId: account.userId,
          syncType: "INCREMENTAL",
          triggeredBy: "WEBHOOK",
        });
      } else if (notificationType === "BFN_INVENTORY_AVAILABILITY_CHANGE") {
        amazonLogger.info(`INVENTORY_CHANGE notification received for seller ${sellerId}. Triggering sync.`);
        await syncAmazonInventory({
          marketplaceAccountId: account.id,
          userId: account.userId,
          triggeredBy: "WEBHOOK",
        });
      }
    }

    await prisma.amazonWebhookEvent.update({
      where: { id: webhookEvent.id },
      data: {
        status: "PROCESSED",
        processedAt: new Date(),
      },
    });

    return { status: "PROCESSED", notificationId };
  } catch (processErr) {
    amazonLogger.error("Failed to process webhook event", { error: processErr.message, notificationId });
    await prisma.amazonWebhookEvent.update({
      where: { id: webhookEvent.id },
      data: {
        status: "FAILED",
        errorMessage: processErr.message,
      },
    });
    return { status: "FAILED", error: processErr.message };
  }
}
