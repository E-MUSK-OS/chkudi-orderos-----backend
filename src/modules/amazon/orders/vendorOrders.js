import axios from "axios";
import { SP_API_REGIONS } from "../common/constants.js";

const paths = {
  PROCUREMENT: "/vendor/orders/v1/purchaseOrders",
  DIRECT: "/vendor/directFulfillment/orders/2021-12-28/purchaseOrders",
};

export async function amazonRead(accessToken, path, params, http = axios) {
  const response = await http.get(SP_API_REGIONS.EU.endpoint + path, {
    params, headers: { "x-amz-access-token": accessToken }, timeout: 15000, maxRedirects: 0,
  });
  return response.data;
}

export async function vendorOrders(accessToken, program, read = amazonRead, maxPages = 10) {
  if (!Object.hasOwn(paths, program)) throw Error("Unknown program");
  const end = Date.now();
  const params = {
    createdAfter: new Date(end - 7 * 86400000).toISOString(),
    createdBefore: new Date(end).toISOString(),
    includeDetails: false, limit: 100,
  };
  const numbers = new Set();
  let nextToken;
  for (let page = 0; page < maxPages; page++) {
    const data = await read(accessToken, paths[program], { ...params, nextToken });
    const result = program === "DIRECT" ? data : data?.payload;
    if (!Array.isArray(result?.orders)) throw Error("Invalid Vendor response");
    for (const order of result.orders) {
      if (typeof order.purchaseOrderNumber !== "string") throw Error("Invalid PO");
      numbers.add(order.purchaseOrderNumber);
    }
    nextToken = result.pagination?.nextToken;
    if (!nextToken) break;
  }
  return { numbers: [...numbers], truncated: Boolean(nextToken) };
}
