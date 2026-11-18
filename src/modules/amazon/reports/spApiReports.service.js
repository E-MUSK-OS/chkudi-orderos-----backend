import axios from "axios";
import zlib from "zlib";
import { executeSpApiRequest } from "../client/spApiClient.js";

/**
 * Service to interact directly with Amazon SP-API Reports API (2021-06-30).
 * Reference: https://developer-docs.amazon.com/sp-api/docs/reports-api-v2021-06-30-reference
 */

/**
 * Requests report creation.
 */
export async function createSpApiReport({
  marketplaceAccountId,
  reportType,
  marketplaceIds,
  dataStartTime = null,
  dataEndTime = null,
  reportOptions = null,
}) {
  const body = {
    reportType,
    marketplaceIds: Array.isArray(marketplaceIds) ? marketplaceIds : [marketplaceIds],
  };

  if (dataStartTime) body.dataStartTime = new Date(dataStartTime).toISOString();
  if (dataEndTime) body.dataEndTime = new Date(dataEndTime).toISOString();
  if (reportOptions) body.reportOptions = reportOptions;

  const response = await executeSpApiRequest({
    marketplaceAccountId,
    method: "POST",
    path: "/reports/2021-06-30/reports",
    data: body,
  });

  return response.reportId;
}

/**
 * Retrieves processing status for a report.
 */
export async function getSpApiReport({ marketplaceAccountId, reportId }) {
  const response = await executeSpApiRequest({
    marketplaceAccountId,
    method: "GET",
    path: `/reports/2021-06-30/reports/${reportId}`,
  });

  return response;
}

/**
 * Retrieves report document download URL and metadata.
 */
export async function getSpApiReportDocument({ marketplaceAccountId, reportDocumentId }) {
  const response = await executeSpApiRequest({
    marketplaceAccountId,
    method: "GET",
    path: `/reports/2021-06-30/documents/${reportDocumentId}`,
  });

  return response;
}

/**
 * Downloads and decompresses the report document.
 */
export async function downloadReportDocument(downloadUrl, compressionAlgorithm = null) {
  const response = await axios.get(downloadUrl, {
    responseType: "arraybuffer",
    timeout: 60000,
  });

  let buffer = Buffer.from(response.data);

  if (compressionAlgorithm === "GZIP") {
    buffer = zlib.gunzipSync(buffer);
  }

  return buffer.toString("utf8");
}
