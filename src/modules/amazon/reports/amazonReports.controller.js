import {
  submitAmazonReportJob,
  pollAndProcessReportJob,
  getReportJobsList,
} from "./amazonReports.service.js";

/**
 * POST /api/v1/amazon/reports/create
 * Submits a new report request.
 */
export async function createReportJobController(req, res, next) {
  try {
    const userId = req.user.id;
    const { marketplaceAccountId, reportType, marketplaceIds, dataStartTime, dataEndTime } = req.body;

    if (!marketplaceAccountId || !reportType) {
      return res.status(400).json({
        success: false,
        message: "marketplaceAccountId and reportType are required.",
      });
    }

    const job = await submitAmazonReportJob({
      userId,
      marketplaceAccountId,
      reportType,
      marketplaceIds,
      dataStartTime,
      dataEndTime,
    });

    return res.status(201).json({
      success: true,
      message: "Amazon report job submitted successfully.",
      data: job,
    });
  } catch (error) {
    next(error);
  }
}

/**
 * GET /api/v1/amazon/reports/jobs
 * List report jobs.
 */
export async function getReportJobsController(req, res, next) {
  try {
    const userId = req.user.id;
    const { marketplaceAccountId, page, limit } = req.query;

    const result = await getReportJobsList({
      userId,
      marketplaceAccountId,
      page,
      limit,
    });

    return res.status(200).json({
      success: true,
      data: result.jobs,
      pagination: result.pagination,
    });
  } catch (error) {
    next(error);
  }
}

/**
 * GET /api/v1/amazon/reports/jobs/:id
 * Poll / check status of a specific report job.
 */
export async function getReportJobByIdController(req, res, next) {
  try {
    const userId = req.user.id;
    const { id } = req.params;

    const job = await pollAndProcessReportJob(id, userId);

    return res.status(200).json({
      success: true,
      data: job,
    });
  } catch (error) {
    next(error);
  }
}
