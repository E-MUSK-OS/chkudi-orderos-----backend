import {
  createFinishingReturnService,
  deleteFinishingReturnService,
  getFinishingReturnsService,
  updateFinishingReturnService,
} from "../services/finishingReturn.service.js";

export async function getFinishingReturns(req, res, next) {
  try {
    const userId = req.user?.id || req.user?.userId || req.user?.ownerId;
    res.status(200).json({ success: true, data: await getFinishingReturnsService(userId) });
  } catch (error) { next(error); }
}

export async function createFinishingReturn(req, res, next) {
  try {
    const userId = req.user?.id || req.user?.userId || req.user?.ownerId;
    const data = await createFinishingReturnService(userId, req.body || {});
    res.status(201).json({ success: true, message: "Finishing Return saved.", data });
  } catch (error) { next(error); }
}

export async function updateFinishingReturn(req, res, next) {
  try {
    const userId = req.user?.id || req.user?.userId || req.user?.ownerId;
    const data = await updateFinishingReturnService(userId, req.params.id, req.body || {});
    res.status(200).json({ success: true, message: "Finishing Return updated.", data });
  } catch (error) { next(error); }
}

export async function deleteFinishingReturn(req, res, next) {
  try {
    const userId = req.user?.id || req.user?.userId || req.user?.ownerId;
    const data = await deleteFinishingReturnService(userId, req.params.id);
    res.status(200).json({ success: true, message: "Finishing Return deleted.", data });
  } catch (error) { next(error); }
}
