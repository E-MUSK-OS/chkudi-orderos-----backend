import { getDepartmentStatusService } from "../services/departmentStatus.service.js";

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
