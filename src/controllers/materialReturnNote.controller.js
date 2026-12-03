import { resolveWorkspaceSuperAdminId } from "../utils/workspace.js";
import {
  getNextMrnNoService,
  createMrnService,
  findMrnsService,
  findMrnByIdService,
  updateMrnService,
  deleteMrnService,
  getMrnMetaService,
  getMrnStaffUsersService,
} from "../services/materialReturnNote.service.js";

const getWorkspaceId = (req) => resolveWorkspaceSuperAdminId(req.user) || req.user.id;

export const getNextMrnNo = async (req, res, next) => {
  try {
    const nextMrnNo = await getNextMrnNoService(getWorkspaceId(req));
    return res.status(200).json({
      success: true,
      data: { nextMrnNo },
    });
  } catch (error) {
    next(error);
  }
};

export const getMrnMeta = async (req, res, next) => {
  try {
    const superAdminId = getWorkspaceId(req);
    const [meta, staffUsers] = await Promise.all([
      getMrnMetaService(superAdminId),
      getMrnStaffUsersService(superAdminId),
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

export const createMrn = async (req, res, next) => {
  try {
    const note = await createMrnService(getWorkspaceId(req), req.body);
    return res.status(201).json({
      success: true,
      message: "Material Return Note created successfully.",
      data: note,
    });
  } catch (error) {
    next(error);
  }
};

export const getMrns = async (req, res, next) => {
  try {
    const result = await findMrnsService(getWorkspaceId(req), req.query);
    return res.status(200).json({
      success: true,
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

export const getMrnById = async (req, res, next) => {
  try {
    const note = await findMrnByIdService(req.params.id, getWorkspaceId(req));
    return res.status(200).json({
      success: true,
      data: note,
    });
  } catch (error) {
    next(error);
  }
};

export const updateMrn = async (req, res, next) => {
  try {
    const note = await updateMrnService(req.params.id, getWorkspaceId(req), req.body);
    return res.status(200).json({
      success: true,
      message: "Material Return Note updated successfully.",
      data: note,
    });
  } catch (error) {
    next(error);
  }
};

export const deleteMrn = async (req, res, next) => {
  try {
    await deleteMrnService(req.params.id, getWorkspaceId(req));
    return res.status(200).json({
      success: true,
      message: "Material Return Note deleted successfully.",
    });
  } catch (error) {
    next(error);
  }
};
