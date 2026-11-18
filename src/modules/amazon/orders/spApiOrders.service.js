import { executeSpApiRequest } from "../client/spApiClient.js";

/**
 * Service to interact directly with the Amazon SP-API Orders API v0.
 * Endpoints: https://developer-docs.amazon.com/sp-api/docs/orders-api-v0-reference
 */

/**
 * Retrieves orders based on filters.
 */
export async function getSpApiOrders({
  marketplaceAccountId,
  marketplaceIds,
  createdAfter,
  createdBefore,
  lastUpdatedAfter,
  orderStatuses,
  fulfillmentChannels,
  maxResultsPerPage = 50,
  nextToken,
}) {
  const params = {
    MarketplaceIds: Array.isArray(marketplaceIds) ? marketplaceIds.join(",") : marketplaceIds,
    MaxResultsPerPage: maxResultsPerPage,
  };

  if (nextToken) {
    params.NextToken = nextToken;
  } else {
    if (createdAfter) params.CreatedAfter = new Date(createdAfter).toISOString();
    if (createdBefore) params.CreatedBefore = new Date(createdBefore).toISOString();
    if (lastUpdatedAfter) params.LastUpdatedAfter = new Date(lastUpdatedAfter).toISOString();
    if (orderStatuses && orderStatuses.length > 0) {
      params.OrderStatuses = Array.isArray(orderStatuses) ? orderStatuses.join(",") : orderStatuses;
    }
    if (fulfillmentChannels && fulfillmentChannels.length > 0) {
      params.FulfillmentChannels = Array.isArray(fulfillmentChannels)
        ? fulfillmentChannels.join(",")
        : fulfillmentChannels;
    }
  }

  const response = await executeSpApiRequest({
    marketplaceAccountId,
    method: "GET",
    path: "/orders/v0/orders",
    params,
  });

  return {
    orders: response.payload?.Orders || [],
    nextToken: response.payload?.NextToken || null,
    createdBefore: response.payload?.CreatedBefore || null,
    lastUpdatedBefore: response.payload?.LastUpdatedBefore || null,
  };
}

/**
 * Retrieves details for a specific order.
 */
export async function getSpApiOrder(marketplaceAccountId, orderId) {
  const response = await executeSpApiRequest({
    marketplaceAccountId,
    method: "GET",
    path: `/orders/v0/orders/${orderId}`,
  });

  return response.payload;
}

/**
 * Retrieves items for a specific order.
 */
export async function getSpApiOrderItems(marketplaceAccountId, orderId, nextToken = null) {
  const params = {};
  if (nextToken) params.NextToken = nextToken;

  const response = await executeSpApiRequest({
    marketplaceAccountId,
    method: "GET",
    path: `/orders/v0/orders/${orderId}/orderItems`,
    params,
  });

  return {
    orderItems: response.payload?.OrderItems || [],
    nextToken: response.payload?.NextToken || null,
    amazonOrderId: response.payload?.AmazonOrderId,
  };
}

/**
 * Retrieves shipping address for a specific order (restricted data / PII).
 */
export async function getSpApiOrderAddress(marketplaceAccountId, orderId) {
  try {
    const response = await executeSpApiRequest({
      marketplaceAccountId,
      method: "GET",
      path: `/orders/v0/orders/${orderId}/address`,
    });
    return response.payload?.ShippingAddress || null;
  } catch (error) {
    // If buyer PII permission is not granted, gracefully return null
    return null;
  }
}

/**
 * Retrieves buyer information for an order (restricted data / PII).
 */
export async function getSpApiOrderBuyerInfo(marketplaceAccountId, orderId) {
  try {
    const response = await executeSpApiRequest({
      marketplaceAccountId,
      method: "GET",
      path: `/orders/v0/orders/${orderId}/buyerInfo`,
    });
    return response.payload || null;
  } catch (error) {
    return null;
  }
}
