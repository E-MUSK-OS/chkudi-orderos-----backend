import {
  getDepartmentStatusService,
  getLotCuttingDetailService,
  getLotPlanningService,
  getLotStageDetailService,
  notifyPlanningUserService,
  toggleLotPlanningCompleteService,
} from "../services/departmentStatus.service.js";

export const getDepartmentStatusController = async (req, res, next) => {
  try {
    const userId = req.user?.id || req.user?.userId;
    const filters = {
      department: req.query.department || "",
      masterSku: req.query.masterSku || "",
      productSku: req.query.productSku || "",
      lotNo: req.query.lotNo || "",
      maxPendingQty: req.query.maxPendingQty ?? "",
    };
    const data = await getDepartmentStatusService(userId, filters);
    return res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const getLotPlanningController = async (req, res, next) => {
  try {
    const userId = req.user?.id || req.user?.userId;
    const data = await getLotPlanningService(userId, req.params.lotNo);
    return res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const toggleLotPlanningCompleteController = async (req, res, next) => {
  try {
    const userId = req.user?.id || req.user?.userId;
    const data = await toggleLotPlanningCompleteService(
      userId,
      req.params.lotNo,
      req.body?.isPlanningComplete
    );
    return res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const notifyPlanningUserController = async (req, res, next) => {
  try {
    const userId = req.user?.id || req.user?.userId;
    const data = await notifyPlanningUserService(userId, req.params.lotNo, req.body || {});
    return res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const getLotCuttingDetailController = async (req, res, next) => {
  try {
    const userId = req.user?.id || req.user?.userId;
    const data = await getLotCuttingDetailService(userId, req.params.lotNo);
    return res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const getLotStageDetailController = async (req, res, next) => {
  try {
    const userId = req.user?.id || req.user?.userId;
    const data = await getLotStageDetailService(
      userId,
      req.params.department,
      req.params.lotNo
    );
    return res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};
