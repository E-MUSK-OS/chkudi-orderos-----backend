import {
  getLotLifeCycleOptionsRepo,
  getLotLifeCycleRepo,
} from "../repositories/lotLifeCycle.repository.js";

export const getLotLifeCycleOptionsService = async (userId) => {
  return getLotLifeCycleOptionsRepo(userId);
};

export const getLotLifeCycleService = async (userId, lotNo) => {
  return getLotLifeCycleRepo(userId, lotNo);
};
