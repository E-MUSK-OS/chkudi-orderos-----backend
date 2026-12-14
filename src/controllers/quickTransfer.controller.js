import {
  createQuickTransferService,
  deleteQuickTransferService,
  getQuickTransfersService,
} from "../services/quickTransfer.service.js";

export const getQuickTransfers = async (req, res, next) => {
  try {
    const userId = req.user?.id || req.user?.userId;
    const data = await getQuickTransfersService(userId);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const createQuickTransfer = async (req, res, next) => {
  try {
    const userId = req.user?.id || req.user?.userId;
    const data = await createQuickTransferService(userId, req.body || {});
    res.status(201).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const deleteQuickTransfer = async (req, res, next) => {
  try {
    const userId = req.user?.id || req.user?.userId;
    const { id } = req.params;
    const data = await deleteQuickTransferService(userId, id);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};
