import {
  getDepartmentStatusRepo,
  getLotCuttingDetailRepo,
  getLotPlanningRepo,
  getLotStageDetailRepo,
  notifyPlanningUserRepo,
  toggleLotPlanningCompleteRepo,
} from "../repositories/departmentStatus.repository.js";

export const getDepartmentStatusService = async (userId, filters) => {
  return getDepartmentStatusRepo(userId, filters);
};

export const getLotPlanningService = async (userId, lotNo) => {
  return getLotPlanningRepo(userId, lotNo);
};

export const toggleLotPlanningCompleteService = async (userId, lotNo, isPlanningComplete) => {
  return toggleLotPlanningCompleteRepo(userId, lotNo, isPlanningComplete);
};

export const notifyPlanningUserService = async (userId, lotNo, payload) => {
  return notifyPlanningUserRepo(userId, lotNo, payload);
};

export const getLotCuttingDetailService = async (userId, lotNo) => {
  return getLotCuttingDetailRepo(userId, lotNo);
};

export const getLotStageDetailService = async (userId, department, lotNo) => {
  return getLotStageDetailRepo(userId, department, lotNo);
};
