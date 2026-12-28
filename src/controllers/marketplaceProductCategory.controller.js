import {
  getMarketplaceProductCategoriesService,
  createMarketplaceProductCategoryService,
  updateMarketplaceProductCategoryService,
  deleteMarketplaceProductCategoryService,
} from "../services/marketplaceProductCategory.service.js";

export const getMarketplaceProductCategories = async (req, res, next) => {
  try {
    const data = await getMarketplaceProductCategoriesService(
      req.user.id,
      req.query.marketplaceName
    );
    return res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const createMarketplaceProductCategory = async (req, res, next) => {
  try {
    const data = await createMarketplaceProductCategoryService(req.user.id, req.body);
    return res.status(201).json({
      success: true,
      message: "Marketplace product category saved successfully.",
      data,
    });
  } catch (err) {
    next(err);
  }
};

export const updateMarketplaceProductCategory = async (req, res, next) => {
  try {
    const data = await updateMarketplaceProductCategoryService(
      req.user.id,
      req.params.id,
      req.body
    );
    return res.status(200).json({
      success: true,
      message: "Marketplace product category updated successfully.",
      data,
    });
  } catch (err) {
    next(err);
  }
};

export const deleteMarketplaceProductCategory = async (req, res, next) => {
  try {
    await deleteMarketplaceProductCategoryService(req.user.id, req.params.id);
    return res.status(200).json({
      success: true,
      message: "Marketplace product category deleted.",
    });
  } catch (err) {
    next(err);
  }
};
