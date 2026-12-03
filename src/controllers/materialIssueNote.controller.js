import { resolveWorkspaceSuperAdminId } from "../utils/workspace.js";
import {
  getNextMinNoService,
  createMinService,
  findMinsService,
  findMinByIdService,
  updateMinService,
  deleteMinService,
  getMinStaffUsersService,
  getMinMetaService,
  getMaterialStockAndTakasService,
} from "../services/materialIssueNote.service.js";

const getWorkspaceId = (req) => resolveWorkspaceSuperAdminId(req.user) || req.user.id;

export const getNextMinNo = async (req, res, next) => {
  try {
    const nextMinNo = await getNextMinNoService(getWorkspaceId(req));
    return res.status(200).json({
      success: true,
      data: { nextMinNo },
    });
  } catch (error) {
    next(error);
  }
};

export const getMinMeta = async (req, res, next) => {
  try {
    const superAdminId = getWorkspaceId(req);
    const [meta, staffUsers] = await Promise.all([
      getMinMetaService(superAdminId),
      getMinStaffUsersService(superAdminId),
    ]);
    return res.status(200).json({
      success: true,
      data: {
        ...meta,
        staffUsers,
      },
    });
  } catch (error) {
    next(error);
  }
};

export const getMaterialStockAndTakas = async (req, res, next) => {
  try {
    const { sku = "", excludeMinId = "" } = req.query;
    const data = await getMaterialStockAndTakasService(
      getWorkspaceId(req),
      sku,
      excludeMinId || null
    );
    return res.status(200).json({
      success: true,
      data,
    });
  } catch (error) {
    next(error);
  }
};

export const createMin = async (req, res, next) => {
  try {
    const note = await createMinService(getWorkspaceId(req), req.body);
    return res.status(201).json({
      success: true,
      message: "Material Issue Note created successfully.",
      data: note,
    });
  } catch (error) {
    next(error);
  }
};

export const getMins = async (req, res, next) => {
  try {
    const result = await findMinsService(getWorkspaceId(req), req.query);
    return res.status(200).json({
      success: true,
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

export const getMinById = async (req, res, next) => {
  try {
    const note = await findMinByIdService(req.params.id, getWorkspaceId(req));
    return res.status(200).json({
      success: true,
      data: note,
    });
  } catch (error) {
    next(error);
  }
};

export const updateMin = async (req, res, next) => {
  try {
    const note = await updateMinService(req.params.id, getWorkspaceId(req), req.body);
    return res.status(200).json({
      success: true,
      message: "Material Issue Note updated successfully.",
      data: note,
    });
  } catch (error) {
    next(error);
  }
};

export const deleteMin = async (req, res, next) => {
  try {
    await deleteMinService(req.params.id, getWorkspaceId(req));
    return res.status(200).json({
      success: true,
      message: "Material Issue Note deleted successfully.",
    });
  } catch (error) {
    next(error);
  }
};
