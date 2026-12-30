import { getDepartmentStatusRepo } from "../repositories/departmentStatus.repository.js";

export const getDepartmentStatusService = async (userId, filters) => {
  return getDepartmentStatusRepo(userId, filters);
};
