import { AppError } from "../utils/AppError.js";
import {
  getMinMetaRepo,
  getMinStaffUsersRepo,
} from "../repositories/materialIssueNote.repository.js";
import {
  getNextMrnNoRepo,
  createMrnRepo,
  findMrnsRepo,
  findMrnByIdRepo,
  updateMrnRepo,
  deleteMrnRepo,
} from "../repositories/materialReturnNote.repository.js";

export const getNextMrnNoService = async (userId) => {
  return getNextMrnNoRepo(userId);
};

export const createMrnService = async (userId, payload) => {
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
  return createMrnRepo(userId, payload);
};

export const findMrnsService = async (userId, query) => {
  return findMrnsRepo(userId, query);
};

export const findMrnByIdService = async (id, userId) => {
  const note = await findMrnByIdRepo(id, userId);
  if (!note) throw new AppError("Material Return Note not found.", 404);
  return note;
};

export const updateMrnService = async (id, userId, payload) => {
  if (!payload || !Array.isArray(payload.items) || payload.items.length === 0) {
    throw new AppError("At least one material item is required.", 400);
  }
  const updated = await updateMrnRepo(id, userId, payload);
  if (!updated) throw new AppError("Material Return Note not found.", 404);
  return updated;
};

export const deleteMrnService = async (id, userId) => {
  const deleted = await deleteMrnRepo(id, userId);
  if (!deleted) throw new AppError("Material Return Note not found.", 404);
  return deleted;
};

export const getMrnMetaService = async (userId) => {
  return getMinMetaRepo(userId);
};

export const getMrnStaffUsersService = async (superAdminId) => {
  return getMinStaffUsersRepo(superAdminId);
};
