import {
  createInHouseJobWorkLayerReturnService,
  deleteInHouseJobWorkLayerReturnService,
  getInHouseJobWorkLayerReturnsService,
  updateInHouseJobWorkLayerReturnService,
} from "../services/inHouseJobWorkLayerReturn.service.js";

export const getInHouseJobWorkLayerReturns = async (req, res, next) => {
  try {
    const userId = req.user?.id || req.user?.userId;
    const data = await getInHouseJobWorkLayerReturnsService(userId);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const createInHouseJobWorkLayerReturn = async (req, res, next) => {
  try {
    const userId = req.user?.id || req.user?.userId;
    const data = await createInHouseJobWorkLayerReturnService(userId, req.body || {});
    res.status(201).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const updateInHouseJobWorkLayerReturn = async (req, res, next) => {
  try {
    const userId = req.user?.id || req.user?.userId;
    const { id } = req.params;
    const data = await updateInHouseJobWorkLayerReturnService(userId, id, req.body || {});
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const deleteInHouseJobWorkLayerReturn = async (req, res, next) => {
  try {
    const userId = req.user?.id || req.user?.userId;
    const { id } = req.params;
    const data = await deleteInHouseJobWorkLayerReturnService(userId, id);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};
