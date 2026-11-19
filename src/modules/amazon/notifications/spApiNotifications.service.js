import { executeSpApiRequest } from "../client/spApiClient.js";

/**
 * Service to interact directly with Amazon SP-API Notifications API v1.
 * Reference: https://developer-docs.amazon.com/sp-api/docs/notifications-api-v1-reference
 */

/**
 * Creates a notification destination (e.g. SQS queue or EventBridge).
 */
export async function createSpApiDestination({
  marketplaceAccountId,
  name,
  sqsArn = null,
  eventBridgeAccountId = null,
  eventBridgeRegion = "eu-west-1",
}) {
  const resource = {};
  if (sqsArn) {
    resource.sqs = { arn: sqsArn };
  } else if (eventBridgeAccountId) {
    resource.eventBridge = {
      accountId: eventBridgeAccountId,
      region: eventBridgeRegion,
    };
  }

  const response = await executeSpApiRequest({
    marketplaceAccountId,
    method: "POST",
    path: "/notifications/v1/destinations",
    data: {
      name,
      resourceSpecification: resource,
    },
  });

  return response.payload;
}

/**
 * Subscribes to a specific notification type (e.g. ORDER_CHANGE).
 */
export async function createSpApiSubscription({
  marketplaceAccountId,
  notificationType,
  destinationId,
}) {
  const response = await executeSpApiRequest({
    marketplaceAccountId,
    method: "POST",
    path: `/notifications/v1/subscriptions/${notificationType}`,
    data: {
      destinationId,
      payloadVersion: "1.0",
    },
  });

  return response.payload;
}

/**
 * Retrieves an active subscription.
 */
export async function getSpApiSubscription({ marketplaceAccountId, notificationType }) {
  const response = await executeSpApiRequest({
    marketplaceAccountId,
    method: "GET",
    path: `/notifications/v1/subscriptions/${notificationType}`,
  });

  return response.payload;
}
