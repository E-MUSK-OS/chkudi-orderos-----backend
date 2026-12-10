import {
  autoGenerateStitchingWorkerRemunerationService,
  createStitchingWorkerRemunerationService,
  deleteStitchingWorkerRemunerationService,
  getCreateMetaService,
  getLotBundleDataService,
  getStitchingWorkerRemunerationByIdService,
  getStitchingWorkerRemunerationsService,
  getStitchingWorkerWorkSummaryService,
  updateStitchingWorkerRemunerationService,
} from "../services/stitchingWorkerRemuneration.service.js";

export const getStitchingWorkerRemunerations = async (req, res, next) => {
  try {
    const userId = req.user.ownerId || req.user.id;
    const data = await getStitchingWorkerRemunerationsService(userId);
    return res.status(200).json({
      success: true,
      message: "Worker remunerations fetched successfully.",
      data,
    });
  } catch (err) {
    next(err);
  }
};

export const getStitchingWorkerRemunerationById = async (req, res, next) => {
  try {
    const userId = req.user.ownerId || req.user.id;
    const data = await getStitchingWorkerRemunerationByIdService(userId, req.params.id);
    return res.status(200).json({
      success: true,
      message: "Worker remuneration fetched successfully.",
      data,
    });
  } catch (err) {
    next(err);
  }
};

export const getCreateMeta = async (req, res, next) => {
  try {
    const userId = req.user.ownerId || req.user.id;
    const data = await getCreateMetaService(userId);
    return res.status(200).json({
      success: true,
      message: "Create metadata fetched successfully.",
      data,
    });
  } catch (err) {
    next(err);
  }
};

export const getLotBundleData = async (req, res, next) => {
  try {
    const userId = req.user.ownerId || req.user.id;
    const data = await getLotBundleDataService(
      userId,
      req.query.lotNo,
      req.query.excludeId
    );
    return res.status(200).json({
      success: true,
      message: "Lot bundle data fetched successfully.",
      data,
    });
  } catch (err) {
    next(err);
  }
};

export const getStitchingWorkerWorkSummary = async (req, res, next) => {
  try {
    const userId = req.user.ownerId || req.user.id;
    const data = await getStitchingWorkerWorkSummaryService(userId, req.query);
    return res.status(200).json({
      success: true,
      message: "Worker work summary fetched successfully.",
      data,
    });
  } catch (err) {
    next(err);
  }
};

export const createStitchingWorkerRemuneration = async (req, res, next) => {
  try {
    const userId = req.user.ownerId || req.user.id;
    const data = await createStitchingWorkerRemunerationService(userId, req.body);
    return res.status(201).json({
      success: true,
      message: "Worker remuneration created successfully.",
      data,
    });
  } catch (err) {
    next(err);
  }
};

export const autoGenerateStitchingWorkerRemuneration = async (req, res, next) => {
  try {
    const userId = req.user.ownerId || req.user.id;
    const data = await autoGenerateStitchingWorkerRemunerationService(userId, req.body);
    return res.status(201).json({
      success: true,
      message: `Auto-generated ${data.createdCount} worker remuneration record(s).`,
      data,
    });
  } catch (err) {
    next(err);
  }
};

export const updateStitchingWorkerRemuneration = async (req, res, next) => {
  try {
    const userId = req.user.ownerId || req.user.id;
    const data = await updateStitchingWorkerRemunerationService(
      userId,
      req.params.id,
      req.body
    );
    return res.status(200).json({
      success: true,
      message: "Worker remuneration updated successfully.",
      data,
    });
  } catch (err) {
    next(err);
  }
};

export const deleteStitchingWorkerRemuneration = async (req, res, next) => {
  try {
    const userId = req.user.ownerId || req.user.id;
    const data = await deleteStitchingWorkerRemunerationService(userId, req.params.id);
    return res.status(200).json({
      success: true,
      message: "Worker remuneration deleted successfully.",
      data,
    });
  } catch (err) {
    next(err);
  }
};
