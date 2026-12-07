import { AppError } from "../utils/AppError.js";
import {
  getNextMinNoRepo,
  createMinRepo,
  findMinsRepo,
  findMinByIdRepo,
  updateMinRepo,
  deleteMinRepo,
  getMinStaffUsersRepo,
  getMinMetaRepo,
  getMaterialStockAndTakasRepo,
} from "../repositories/materialIssueNote.repository.js";

export const getNextMinNoService = async (userId) => {
  return getNextMinNoRepo(userId);
};

export const createMinService = async (userId, payload) => {
  const hasParty = Boolean(
    (payload?.partyId && String(payload.partyId).trim()) ||
      (payload?.partyName && String(payload.partyName).trim())
  );
  if (!hasParty) {
    throw new AppError("Party Name is required.", 400);
  }
  if (!payload || !Array.isArray(payload.items) || payload.items.length === 0) {
    throw new AppError("At least one material item is required.", 400);
  }
  return createMinRepo(userId, payload);
};

export const findMinsService = async (userId, query) => {
  return findMinsRepo(userId, query);
};

export const findMinByIdService = async (id, userId) => {
  const note = await findMinByIdRepo(id, userId);
  if (!note) throw new AppError("Material Issue Note not found.", 404);
  return note;
};

export const updateMinService = async (id, userId, payload) => {
  if (!payload || !Array.isArray(payload.items) || payload.items.length === 0) {
    throw new AppError("At least one material item is required.", 400);
  }
  const updated = await updateMinRepo(id, userId, payload);
  if (!updated) throw new AppError("Material Issue Note not found.", 404);
  return updated;
};

export const deleteMinService = async (id, userId) => {
  const deleted = await deleteMinRepo(id, userId);
  if (!deleted) throw new AppError("Material Issue Note not found.", 404);
  return deleted;
};

export const getMinStaffUsersService = async (superAdminId) => {
  return getMinStaffUsersRepo(superAdminId);
};

export const getMinMetaService = async (userId) => {
  return getMinMetaRepo(userId);
};

export const getMaterialStockAndTakasService = async (userId, sku, excludeMinId) => {
  return getMaterialStockAndTakasRepo(userId, sku, excludeMinId);
};
