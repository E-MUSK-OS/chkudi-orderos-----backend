import {
  getMarketplacePoliciesService,
  createMarketplacePolicyService,
  updateMarketplacePolicyService,
  deleteMarketplacePolicyService,
} from "../services/marketplacePolicy.service.js";

export const getMarketplacePolicies = async (req, res, next) => {
  try {
    const data = await getMarketplacePoliciesService(req.user.id);
    return res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const createMarketplacePolicy = async (req, res, next) => {
  try {
    const data = await createMarketplacePolicyService(req.user.id, req.body);
    return res.status(201).json({
      success: true,
      message: "Marketplace policy saved successfully.",
      data,
    });
  } catch (err) {
    next(err);
  }
};

export const updateMarketplacePolicy = async (req, res, next) => {
  try {
    const data = await updateMarketplacePolicyService(
      req.user.id,
      req.params.id,
      req.body
    );
    return res.status(200).json({
      success: true,
      message: "Marketplace policy updated successfully.",
      data,
    });
  } catch (err) {
    next(err);
  }
};

export const deleteMarketplacePolicy = async (req, res, next) => {
  try {
    await deleteMarketplacePolicyService(req.user.id, req.params.id);
    return res.status(200).json({
      success: true,
      message: "Marketplace policy deleted.",
    });
  } catch (err) {
    next(err);
  }
};
