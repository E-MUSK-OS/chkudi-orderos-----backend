import { resolveWorkspaceSuperAdminId } from "../utils/workspace.js";
import {
  getNextQcNoService,
  findPendingQcsService,
  findCompletedQcsService,
  findQcByIdService,
  createQcService,
  createBatchQcService,
  updateQcService,
  deleteQcService,
  getQcStaffUsersService,
} from "../services/qualityCheck.service.js";

const getWorkspaceId = (req) => resolveWorkspaceSuperAdminId(req.user) || req.user.id;

export const getNextQcNo = async (req, res, next) => {
  try {
    const nextQcNo = await getNextQcNoService(getWorkspaceId(req));
    return res.status(200).json({
      success: true,
      data: { nextQcNo },
    });
  } catch (error) {
    next(error);
  }
};

export const getQcMeta = async (req, res, next) => {
  try {
    const staffUsers = await getQcStaffUsersService(getWorkspaceId(req));
    return res.status(200).json({
      success: true,
      data: { staffUsers },
    });
  } catch (error) {
    next(error);
  }
};

export const getPendingQcs = async (req, res, next) => {
  try {
    const result = await findPendingQcsService(getWorkspaceId(req), req.query);
    return res.status(200).json({
      success: true,
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

export const getCompletedQcs = async (req, res, next) => {
  try {
    const result = await findCompletedQcsService(getWorkspaceId(req), req.query);
    return res.status(200).json({
      success: true,
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

export const getQcById = async (req, res, next) => {
  try {
    const row = await findQcByIdService(req.params.id, getWorkspaceId(req));
    return res.status(200).json({
      success: true,
      data: row,
    });
  } catch (error) {
    next(error);
  }
};

export const createQc = async (req, res, next) => {
  try {
    const row = await createQcService(getWorkspaceId(req), req.body);
    return res.status(201).json({
      success: true,
      message: "Quality Check saved successfully.",
      data: row,
    });
  } catch (error) {
    next(error);
  }
};

export const createBatchQc = async (req, res, next) => {
  try {
    const rows = await createBatchQcService(getWorkspaceId(req), req.body);
    return res.status(201).json({
      success: true,
      message: `Saved ${rows.length} Quality Check record(s).`,
      data: rows,
    });
  } catch (error) {
    next(error);
  }
};

export const updateQc = async (req, res, next) => {
  try {
    const row = await updateQcService(req.params.id, getWorkspaceId(req), req.body);
    return res.status(200).json({
      success: true,
      message: "Quality Check updated successfully.",
      data: row,
    });
  } catch (error) {
    next(error);
  }
};

export const deleteQc = async (req, res, next) => {
  try {
    await deleteQcService(req.params.id, getWorkspaceId(req));
    return res.status(200).json({
      success: true,
      message: "Quality Check deleted successfully.",
    });
  } catch (error) {
    next(error);
  }
};
