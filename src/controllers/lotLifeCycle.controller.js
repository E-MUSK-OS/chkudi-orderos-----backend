import {
  getLotLifeCycleOptionsService,
  getLotLifeCycleService,
} from "../services/lotLifeCycle.service.js";

export const getLotLifeCycleOptionsController = async (req, res, next) => {
  try {
    const data = await getLotLifeCycleOptionsService(req.user.id);
    return res.status(200).json({ success: true, data });
  } catch (err) {
    return next(err);
  }
};

export const getLotLifeCycleController = async (req, res, next) => {
  try {
    const data = await getLotLifeCycleService(req.user.id, req.params.lotNo);
    return res.status(200).json({ success: true, data });
  } catch (err) {
    return next(err);
  }
};
