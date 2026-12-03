import { AppError } from "../utils/AppError.js";
import { getMinStaffUsersRepo } from "../repositories/materialIssueNote.repository.js";
import {
  getNextQcNoRepo,
  findPendingQcsRepo,
  findCompletedQcsRepo,
  findQcByIdRepo,
  createQcRepo,
  createBatchQcRepo,
  updateQcRepo,
  deleteQcRepo,
} from "../repositories/qualityCheck.repository.js";

export const getNextQcNoService = async (userId) => {
  return getNextQcNoRepo(userId);
};

export const findPendingQcsService = async (userId, query) => {
  return findPendingQcsRepo(userId, query);
};

export const findCompletedQcsService = async (userId, query) => {
  return findCompletedQcsRepo(userId, query);
};

export const findQcByIdService = async (id, userId) => {
  const row = await findQcByIdRepo(id, userId);
  if (!row) throw new AppError("Quality Check record not found.", 404);
  return row;
};

export const createQcService = async (userId, payload) => {
  if (!payload || !payload.takaNo || !payload.sku) {
    throw new AppError("Taka No and Material SKU are required.", 400);
  }
  return createQcRepo(userId, payload);
};

export const createBatchQcService = async (userId, payload) => {
  const rows = payload?.items;
  if (!Array.isArray(rows) || rows.length === 0) {
    throw new AppError("At least one taka entry is required.", 400);
  }
  return createBatchQcRepo(userId, rows);
};

export const updateQcService = async (id, userId, payload) => {
  const updated = await updateQcRepo(id, userId, payload);
  if (!updated) throw new AppError("Quality Check record not found.", 404);
  return updated;
};

export const deleteQcService = async (id, userId) => {
  const deleted = await deleteQcRepo(id, userId);
  if (!deleted) throw new AppError("Quality Check record not found.", 404);
  return deleted;
};

export const getQcStaffUsersService = async (superAdminId) => {
  return getMinStaffUsersRepo(superAdminId);
};
