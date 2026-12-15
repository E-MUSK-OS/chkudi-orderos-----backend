import {
  createRepairingReturnService,
  deleteRepairingReturnService,
  getRepairingReturnsService,
  updateRepairingReturnService,
} from "../services/repairingReturn.service.js";

export const getRepairingReturns = async (req, res, next) => {
  try {
    const userId = req.user?.id || req.user?.userId;
    const data = await getRepairingReturnsService(userId);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const createRepairingReturn = async (req, res, next) => {
  try {
    const userId = req.user?.id || req.user?.userId;
    const data = await createRepairingReturnService(userId, req.body || {});
    res.status(201).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const updateRepairingReturn = async (req, res, next) => {
  try {
    const userId = req.user?.id || req.user?.userId;
    const { id } = req.params;
    const data = await updateRepairingReturnService(userId, id, req.body || {});
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const deleteRepairingReturn = async (req, res, next) => {
  try {
    const userId = req.user?.id || req.user?.userId;
    const { id } = req.params;
    const data = await deleteRepairingReturnService(userId, id);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};
