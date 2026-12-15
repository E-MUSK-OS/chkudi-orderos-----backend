import {
  createInHouseJobWorkReturnService,
  deleteInHouseJobWorkReturnService,
  getInHouseJobWorkReturnsService,
  updateInHouseJobWorkReturnService,
} from "../services/inHouseJobWorkReturn.service.js";

export const getInHouseJobWorkReturns = async (req, res, next) => {
  try {
    const userId = req.user?.id || req.user?.userId;
    const data = await getInHouseJobWorkReturnsService(userId);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const createInHouseJobWorkReturn = async (req, res, next) => {
  try {
    const userId = req.user?.id || req.user?.userId;
    const data = await createInHouseJobWorkReturnService(userId, req.body || {});
    res.status(201).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const updateInHouseJobWorkReturn = async (req, res, next) => {
  try {
    const userId = req.user?.id || req.user?.userId;
    const { id } = req.params;
    const data = await updateInHouseJobWorkReturnService(userId, id, req.body || {});
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const deleteInHouseJobWorkReturn = async (req, res, next) => {
  try {
    const userId = req.user?.id || req.user?.userId;
    const { id } = req.params;
    const data = await deleteInHouseJobWorkReturnService(userId, id);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};
