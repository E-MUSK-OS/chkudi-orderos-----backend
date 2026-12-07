import { AppError } from "../utils/AppError.js";
import {
  findStockAssessmentsRepo,
  findStockAssessmentPartiesRepo,
  findPartyMaterialsForAssessmentRepo,
  createStockAssessmentsRepo,
  updateStockAssessmentRepo,
  updateStockAssessmentStatusRepo,
  deleteStockAssessmentRepo,
} from "../repositories/stockAssessment.repository.js";

export const findStockAssessmentsService = async (userId, query) => {
  return findStockAssessmentsRepo(userId, query);
};

export const findStockAssessmentPartiesService = async (userId) => {
  return findStockAssessmentPartiesRepo(userId);
};

export const findPartyMaterialsForAssessmentService = async (
  userId,
  partyName,
  partyId
) => {
  return findPartyMaterialsForAssessmentRepo(userId, partyName, partyId);
};

export const createStockAssessmentsService = async (userId, payload) => {
  if (!payload?.partyName) {
    throw new AppError("Party is required for stock assessment.", 400);
  }
  if (!Array.isArray(payload?.items) || payload.items.length === 0) {
    throw new AppError("Please select at least one material to assess.", 400);
  }
  return createStockAssessmentsRepo(userId, payload);
};

export const updateStockAssessmentService = async (id, userId, payload) => {
  const updated = await updateStockAssessmentRepo(id, userId, payload);
  if (!updated) throw new AppError("Stock assessment record not found.", 404);
  return updated;
};

export const updateStockAssessmentStatusService = async (
  id,
  userId,
  status,
  pin
) => {
  const allowed = ["Pending", "Accepted", "Rejected"];
  if (!allowed.includes(status)) {
    throw new AppError("Invalid assessment status.", 400);
  }
  const cleanPin = String(pin || "").trim();
  if (!/^\d{4}$/.test(cleanPin)) {
    throw new AppError("4-digit authorization PIN is required.", 400);
  }
  if (
    process.env.STOCK_ASSESSMENT_PIN &&
    cleanPin !== process.env.STOCK_ASSESSMENT_PIN
  ) {
    throw new AppError("Invalid authorization PIN.", 403);
  }
  const updated = await updateStockAssessmentStatusRepo(id, userId, status);
  if (!updated) throw new AppError("Stock assessment record not found.", 404);
  return updated;
};

export const deleteStockAssessmentService = async (id, userId) => {
  const deleted = await deleteStockAssessmentRepo(id, userId);
  if (!deleted) throw new AppError("Stock assessment record not found.", 404);
  return deleted;
};
