import { executeSpApiRequest } from "../client/spApiClient.js";

/**
 * Service to interact directly with the Amazon Easy Ship API (2022-03-23).
 * Reference: https://developer-docs.amazon.com/sp-api/docs/easy-ship-api-v2022-03-23-reference
 */

/**
 * Retrieves available pickup time slots for an Easy Ship order.
 */
export async function getSpApiTimeSlots({
  marketplaceAccountId,
  amazonOrderId,
  marketplaceId,
  packageDimensions,
  packageWeight,
}) {
  const body = {
    amazonOrderId,
    marketplaceId,
  };

  if (packageDimensions) body.packageDimensions = packageDimensions;
  if (packageWeight) body.packageWeight = packageWeight;

  const response = await executeSpApiRequest({
    marketplaceAccountId,
    method: "POST",
    path: "/easyShip/2022-03-23/timeSlot",
    data: body,
  });

  return response.timeSlots || [];
}

/**
 * Schedules an Easy Ship package and generates shipping details.
 */
export async function createSpApiScheduledPackage({
  marketplaceAccountId,
  amazonOrderId,
  marketplaceId,
  packageDetails,
}) {
  const body = {
    amazonOrderId,
    marketplaceId,
    packageDetails,
  };

  const response = await executeSpApiRequest({
    marketplaceAccountId,
    method: "POST",
    path: "/easyShip/2022-03-23/package",
    data: body,
  });

  return response;
}

/**
 * Retrieves scheduled package details and tracking info for an order.
 */
export async function getSpApiScheduledPackage({
  marketplaceAccountId,
  amazonOrderId,
  marketplaceId,
}) {
  const response = await executeSpApiRequest({
    marketplaceAccountId,
    method: "GET",
    path: "/easyShip/2022-03-23/package",
    params: {
      amazonOrderId,
      marketplaceId,
    },
  });

  return response;
}
