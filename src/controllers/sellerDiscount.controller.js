import {
  getSellerDiscountsService,
  getSellerDiscountSubSkusService,
  createSellerDiscountService,
  updateSellerDiscountService,
  deleteSellerDiscountService,
} from "../services/sellerDiscount.service.js";

export const getSellerDiscounts = async (req, res, next) => {
  try {
    const data = await getSellerDiscountsService(req.user.id);
    return res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const getSellerDiscountSubSkus = async (req, res, next) => {
  try {
    const data = await getSellerDiscountSubSkusService(
      req.user.id,
      req.query.marketplaceName
    );
    return res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const createSellerDiscount = async (req, res, next) => {
  try {
    const data = await createSellerDiscountService(req.user.id, req.body);
    return res.status(201).json({
      success: true,
      message: "Seller discount record saved successfully.",
      data,
    });
  } catch (err) {
    next(err);
  }
};

export const updateSellerDiscount = async (req, res, next) => {
  try {
    const data = await updateSellerDiscountService(
      req.user.id,
      req.params.id,
      req.body
    );
    return res.status(200).json({
      success: true,
      message: "Seller discount record updated successfully.",
      data,
    });
  } catch (err) {
    next(err);
  }
};

export const deleteSellerDiscount = async (req, res, next) => {
  try {
    await deleteSellerDiscountService(req.user.id, req.params.id);
    return res.status(200).json({
      success: true,
      message: "Seller discount record deleted.",
    });
  } catch (err) {
    next(err);
  }
};
