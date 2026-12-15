import {
  createRepairingRemunerationService,
  deleteRepairingRemunerationService,
  getRepairingRemunerationsService,
} from "../services/repairingRemuneration.service.js";

export const getRepairingRemunerations = async (req, res, next) => {
  try {
    const userId = req.user?.id || req.user?.userId;
    const data = await getRepairingRemunerationsService(userId);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const createRepairingRemuneration = async (req, res, next) => {
  try {
    const userId = req.user?.id || req.user?.userId;
    const data = await createRepairingRemunerationService(userId, req.body || {});
    res.status(201).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const deleteRepairingRemuneration = async (req, res, next) => {
  try {
    const userId = req.user?.id || req.user?.userId;
    const { id } = req.params;
    const data = await deleteRepairingRemunerationService(userId, id);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};
