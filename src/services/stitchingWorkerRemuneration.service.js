import {
  autoGenerateStitchingWorkerRemunerationRepo,
  createStitchingWorkerRemunerationRepo,
  deleteStitchingWorkerRemunerationRepo,
  getCreateMetaRepo,
  getLotBundleDataRepo,
  getStitchingWorkerRemunerationByIdRepo,
  getStitchingWorkerRemunerationsRepo,
  getStitchingWorkerWorkSummaryRepo,
  updateStitchingWorkerRemunerationRepo,
} from "../repositories/stitchingWorkerRemuneration.repository.js";

export const getStitchingWorkerRemunerationsService = async (userId) => {
  return getStitchingWorkerRemunerationsRepo(userId);
};

export const getStitchingWorkerRemunerationByIdService = async (userId, id) => {
  return getStitchingWorkerRemunerationByIdRepo(userId, id);
};

export const getCreateMetaService = async (userId) => {
  return getCreateMetaRepo(userId);
};

export const getLotBundleDataService = async (userId, lotNo, excludeId) => {
  return getLotBundleDataRepo(userId, lotNo, excludeId);
};

export const getStitchingWorkerWorkSummaryService = async (userId, query) => {
  return getStitchingWorkerWorkSummaryRepo(userId, query);
};

export const createStitchingWorkerRemunerationService = async (userId, payload) => {
  return createStitchingWorkerRemunerationRepo(userId, payload);
};

export const autoGenerateStitchingWorkerRemunerationService = async (userId, payload) => {
  return autoGenerateStitchingWorkerRemunerationRepo(userId, payload);
};

export const updateStitchingWorkerRemunerationService = async (userId, id, payload) => {
  return updateStitchingWorkerRemunerationRepo(userId, id, payload);
};

export const deleteStitchingWorkerRemunerationService = async (userId, id) => {
  return deleteStitchingWorkerRemunerationRepo(userId, id);
};
