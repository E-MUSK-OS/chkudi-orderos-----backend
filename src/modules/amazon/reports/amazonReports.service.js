import prisma from "../../../config/prisma.js";
import {
  createSpApiReport,
  getSpApiReport,
  getSpApiReportDocument,
  downloadReportDocument,
} from "./spApiReports.service.js";
import { saveShippingDocToNas } from "../shipments/spApiShippingDocs.service.js";
import { amazonLogger } from "../common/logger.js";
import { MARKETPLACE_IDS } from "../common/constants.js";

/**
 * Creates and tracks an Amazon Report Job.
 */
export async function submitAmazonReportJob({
  userId,
  marketplaceAccountId,
  reportType,
  marketplaceIds = [],
  dataStartTime = null,
  dataEndTime = null,
}) {
  const account = await prisma.marketplaceAccount.findFirst({
    where: { id: marketplaceAccountId, userId },
    include: { connection: true },
  });

  if (!account || !account.connection) {
    throw new Error("Marketplace account or connection not found.");
  }

  const targetMarketplaceIds =
    marketplaceIds.length > 0
      ? marketplaceIds
      : [account.connection.defaultMarketplaceId || MARKETPLACE_IDS.IN.id];

  const reportId = await createSpApiReport({
    marketplaceAccountId,
    reportType,
    marketplaceIds: targetMarketplaceIds,
    dataStartTime,
    dataEndTime,
  });

  const job = await prisma.amazonReportJob.create({
    data: {
      userId,
      marketplaceAccountId,
      reportType,
      reportId,
      status: "SUBMITTED",
      parameters: {
        marketplaceIds: targetMarketplaceIds,
        dataStartTime,
        dataEndTime,
      },
    },
  });

  return job;
}

/**
 * Checks report processing status and downloads document if ready.
 */
export async function pollAndProcessReportJob(jobId, userId) {
  const job = await prisma.amazonReportJob.findFirst({
    where: { id: jobId, userId },
  });

  if (!job || !job.reportId) {
    throw new Error("Report job not found.");
  }

  const reportInfo = await getSpApiReport({
    marketplaceAccountId: job.marketplaceAccountId,
    reportId: job.reportId,
  });

  const processingStatus = reportInfo.processingStatus; // SUBMITTED, IN_QUEUE, IN_PROGRESS, DONE, CANCELLED, FATAL
  const reportDocumentId = reportInfo.reportDocumentId;

  let downloadedPath = job.downloadedPath;
  let completedAt = job.completedAt;

  if (processingStatus === "DONE" && reportDocumentId && !downloadedPath) {
    try {
      const docInfo = await getSpApiReportDocument({
        marketplaceAccountId: job.marketplaceAccountId,
        reportDocumentId,
      });

      const reportContent = await downloadReportDocument(
        docInfo.url,
        docInfo.compressionAlgorithm
      );

      // Save to NAS storage
      const saved = await saveShippingDocToNas({
        userId,
        orderNumber: `report-${job.id}`,
        fileBuffer: Buffer.from(reportContent, "utf8"),
        fileType: "csv",
      });

      downloadedPath = saved.fileUrl;
      completedAt = new Date();
    } catch (docErr) {
      amazonLogger.error("Failed to download completed report document", { error: docErr.message });
    }
  }

  const updatedJob = await prisma.amazonReportJob.update({
    where: { id: job.id },
    data: {
      status: processingStatus,
      reportDocumentId: reportDocumentId || job.reportDocumentId,
      downloadedPath,
      completedAt,
    },
  });

  return updatedJob;
}

/**
 * Lists report jobs for a user with pagination.
 */
export async function getReportJobsList({ userId, marketplaceAccountId, page = 1, limit = 20 }) {
  const where = { userId };
  if (marketplaceAccountId) where.marketplaceAccountId = marketplaceAccountId;

  const pageNum = Math.max(1, Number(page) || 1);
  const limitNum = Math.min(100, Math.max(1, Number(limit) || 20));
  const skip = (pageNum - 1) * limitNum;

  const [jobs, total] = await Promise.all([
    prisma.amazonReportJob.findMany({
      where,
      skip,
      take: limitNum,
      orderBy: { requestedAt: "desc" },
      include: {
        marketplaceAccount: {
          select: { sellerName: true, sellerCode: true, displayName: true },
        },
      },
    }),
    prisma.amazonReportJob.count({ where }),
  ]);

  return {
    jobs,
    pagination: {
      page: pageNum,
      limit: limitNum,
      total,
      totalPages: Math.ceil(total / limitNum),
    },
  };
}
