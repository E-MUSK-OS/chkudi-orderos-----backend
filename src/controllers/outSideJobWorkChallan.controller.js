import {
  getOutSideJobWorkChallansService,
  getOutSideJobWorkChallanByIdService,
  createOutSideJobWorkChallanService,
  updateOutSideJobWorkChallanService,
  deleteOutSideJobWorkChallanService,
} from "../services/outSideJobWorkChallan.service.js";

export const getOutSideJobWorkChallans = async (req, res, next) => {
  try {
    const data = await getOutSideJobWorkChallansService(req.user.id);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const getOutSideJobWorkChallanById = async (req, res, next) => {
  try {
    const record = await getOutSideJobWorkChallanByIdService(
      req.user.id,
      req.params.id
    );
    if (!record) {
      return res
        .status(404)
        .json({ success: false, message: "Job Work Challan not found" });
    }
    res.status(200).json({ success: true, data: record });
  } catch (err) {
    next(err);
  }
};

export const createOutSideJobWorkChallan = async (req, res, next) => {
  try {
    const record = await createOutSideJobWorkChallanService(
      req.user.id,
      req.body || {}
    );
    res.status(201).json({ success: true, data: record });
  } catch (err) {
    next(err);
  }
};

export const updateOutSideJobWorkChallan = async (req, res, next) => {
  try {
    const record = await updateOutSideJobWorkChallanService(
      req.user.id,
      req.params.id,
      req.body || {}
    );
    if (!record) {
      return res
        .status(404)
        .json({ success: false, message: "Job Work Challan not found" });
    }
    res.status(200).json({ success: true, data: record });
  } catch (err) {
    next(err);
  }
};

export const deleteOutSideJobWorkChallan = async (req, res, next) => {
  try {
    const record = await deleteOutSideJobWorkChallanService(
      req.user.id,
      req.params.id
    );
    if (!record) {
      return res
        .status(404)
        .json({ success: false, message: "Job Work Challan not found" });
    }
    res.status(200).json({ success: true, data: record });
  } catch (err) {
    next(err);
  }
};
