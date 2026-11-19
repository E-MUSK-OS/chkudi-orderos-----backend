import { executeSpApiRequest } from "../client/spApiClient.js";

/**
 * Service to interact directly with Amazon SP-API Catalog Items API (2022-04-01)
 * and Listings Items API (2021-08-01).
 * Docs: https://developer-docs.amazon.com/sp-api/docs/catalog-items-api-v2022-04-01-reference
 */

/**
 * Retrieves catalog details for a single ASIN.
 */
export async function getSpApiCatalogItem({
  marketplaceAccountId,
  asin,
  marketplaceIds,
  includedData = ["attributes", "images", "summaries", "productTypes"],
}) {
  const params = {
    marketplaceIds: Array.isArray(marketplaceIds) ? marketplaceIds.join(",") : marketplaceIds,
    includedData: Array.isArray(includedData) ? includedData.join(",") : includedData,
  };

  const response = await executeSpApiRequest({
    marketplaceAccountId,
    method: "GET",
    path: `/catalog/2022-04-01/items/${asin}`,
    params,
  });

  return response;
}

/**
 * Searches catalog items by keywords or identifiers (e.g. EAN, UPC, ASIN).
 */
export async function searchSpApiCatalogItems({
  marketplaceAccountId,
  keywords,
  marketplaceIds,
  identifiers,
  identifierType,
  pageSize = 20,
  pageToken,
}) {
  const params = {
    marketplaceIds: Array.isArray(marketplaceIds) ? marketplaceIds.join(",") : marketplaceIds,
    pageSize,
  };

  if (keywords) params.keywords = keywords;
  if (identifiers && identifiers.length > 0) {
    params.identifiers = Array.isArray(identifiers) ? identifiers.join(",") : identifiers;
    params.identifierType = identifierType || "ASIN";
  }
  if (pageToken) params.pageToken = pageToken;

  const response = await executeSpApiRequest({
    marketplaceAccountId,
    method: "GET",
    path: "/catalog/2022-04-01/items",
    params,
  });

  return {
    items: response.items || [],
    pagination: response.pagination || null,
  };
}

/**
 * Retrieves details for a specific seller listing item.
 */
export async function getSpApiListingsItem({
  marketplaceAccountId,
  sellerId,
  sku,
  marketplaceIds,
  includedData = ["summaries", "attributes", "issues", "offers", "fulfillmentAvailability"],
}) {
  const params = {
    marketplaceIds: Array.isArray(marketplaceIds) ? marketplaceIds.join(",") : marketplaceIds,
    includedData: Array.isArray(includedData) ? includedData.join(",") : includedData,
  };

  const response = await executeSpApiRequest({
    marketplaceAccountId,
    method: "GET",
    path: `/listings/2021-08-01/items/${sellerId}/${encodeURIComponent(sku)}`,
    params,
  });

  return response;
}
