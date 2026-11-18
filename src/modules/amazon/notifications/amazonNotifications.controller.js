import { processAmazonWebhookNotification } from "./amazonNotifications.service.js";

/**
 * POST /api/v1/amazon/notifications/webhook
 * Public webhook endpoint for Amazon SP-API / AWS SNS notifications.
 */
export async function handleAmazonWebhookController(req, res) {
  try {
    const result = await processAmazonWebhookNotification(req.body, req.headers);
    return res.status(200).json({
      success: true,
      data: result,
    });
  } catch (error) {
    return res.status(200).json({
      success: false,
      message: error.message,
    });
  }
}
