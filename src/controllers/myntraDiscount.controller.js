import {
  applyMyntraDiscountService,
  deleteMyntraDiscountService,
  listMyntraDiscountsService,
  resyncMyntraDiscountService,
} from "../services/myntraDiscount.service.js";

export const listMyntraDiscountsController = async (req, res, next) => {
  try {
    const data = await listMyntraDiscountsService(req.user.id);
    return res.status(200).json({ success: true, ...data });
  } catch (err) {
    next(err);
  }
};

export const applyMyntraDiscountController = async (req, res, next) => {
  try {
    const data = await applyMyntraDiscountService(req.user.id, req.body || {});
    return res.status(200).json({ success: true, ...data });
  } catch (err) {
    next(err);
  }
};

export const resyncMyntraDiscountController = async (req, res, next) => {
  try {
    const data = await resyncMyntraDiscountService(req.user.id, req.params.id);
    return res.status(200).json({ success: true, ...data });
  } catch (err) {
    next(err);
  }
};

export const deleteMyntraDiscountController = async (req, res, next) => {
  try {
    const zeroOverride = String(req.query?.zeroOverride || "").toLowerCase() === "true";
    const data = await deleteMyntraDiscountService(req.user.id, req.params.id, { zeroOverride });
    return res.status(200).json({ success: true, ...data });
  } catch (err) {
    next(err);
  }
};
