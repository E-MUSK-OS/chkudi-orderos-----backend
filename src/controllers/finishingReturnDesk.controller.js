import {
  createFinishingReturnDeskService,
  deleteFinishingReturnDeskService,
  getFinishingReturnDeskService,
} from "../services/finishingReturnDesk.service.js";

export const getFinishingReturnDesk = async (req, res, next) => {
  try {
    const userId = req.user?.id || req.user?.userId;
    const data = await getFinishingReturnDeskService(userId);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const createFinishingReturnDesk = async (req, res, next) => {
  try {
    const userId = req.user?.id || req.user?.userId;
    const data = await createFinishingReturnDeskService(userId, req.body || {});
    res.status(201).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const deleteFinishingReturnDesk = async (req, res, next) => {
  try {
    const userId = req.user?.id || req.user?.userId;
    const { id } = req.params;
    const data = await deleteFinishingReturnDeskService(userId, id);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};
