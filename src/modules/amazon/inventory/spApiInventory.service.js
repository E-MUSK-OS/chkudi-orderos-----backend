import { executeSpApiRequest } from "../client/spApiClient.js";

/**
 * Service to interact directly with the Amazon SP-API FBA Inventory API v1.
 * Reference: https://developer-docs.amazon.com/sp-api/docs/fba-inventory-api-v1-reference
 */

/**
 * Retrieves inventory summaries from Amazon FBA Inventory API.
 */
export async function getSpApiFbaInventorySummaries({
  marketplaceAccountId,
  marketplaceIds,
  details = true,
  startDateTime = null,
  sellerSkus = [],
  nextToken = null,
}) {
  const params = {
    granularityType: "Marketplace",
    granularityId: Array.isArray(marketplaceIds) ? marketplaceIds[0] : marketplaceIds,
    marketplaceIds: Array.isArray(marketplaceIds) ? marketplaceIds.join(",") : marketplaceIds,
    details: details ? "true" : "false",
  };

  if (nextToken) {
    params.nextToken = nextToken;
  }
  if (startDateTime) {
    params.startDateTime = new Date(startDateTime).toISOString();
  }
  if (sellerSkus && sellerSkus.length > 0) {
    params.sellerSkus = sellerSkus.join(",");
  }

  const response = await executeSpApiRequest({
    marketplaceAccountId,
    method: "GET",
    path: "/fba/inventory/v1/summaries",
    params,
  });

  return {
    inventorySummaries: response.payload?.inventorySummaries || [],
    nextToken: response.pagination?.nextToken || null,
  };
}
