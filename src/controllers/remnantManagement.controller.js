import { resolveWorkspaceSuperAdminId } from "../utils/workspace.js";
import {
  findRemnantInwardsService,
  findRemnantBasketsService,
  createRemnantBasketService,
  toggleRemnantBasketFullService,
  createRemnantInwardService,
  updateRemnantInwardQtyService,
  deleteRemnantInwardService,
  findRemnantOutwardsService,
  createRemnantOutwardService,
  updateRemnantOutwardQtyService,
  deleteRemnantOutwardService,
} from "../services/remnantManagement.service.js";

const getWorkspaceId = (req) => resolveWorkspaceSuperAdminId(req.user) || req.user.id;

export const listRemnantInwards = async (req, res, next) => {
  try {
    const data = await findRemnantInwardsService(getWorkspaceId(req), req.query);
    return res.status(200).json({ success: true, data });
  } catch (error) {
    next(error);
  }
};

export const listRemnantBaskets = async (req, res, next) => {
  try {
    const data = await findRemnantBasketsService(getWorkspaceId(req), req.query);
    return res.status(200).json({ success: true, data });
  } catch (error) {
    next(error);
  }
};

export const createRemnantBasket = async (req, res, next) => {
  try {
    const data = await createRemnantBasketService(getWorkspaceId(req), req.body);
    return res.status(201).json({
      success: true,
      message: "Basket created successfully.",
      data,
    });
  } catch (error) {
    next(error);
  }
};

export const toggleRemnantBasketFull = async (req, res, next) => {
  try {
    const data = await toggleRemnantBasketFullService(
      req.params.id,
      getWorkspaceId(req),
      req.body?.isFull
    );
    return res.status(200).json({
      success: true,
      message: "Basket status updated.",
      data,
    });
  } catch (error) {
    next(error);
  }
};

export const createRemnantInward = async (req, res, next) => {
  try {
    const data = await createRemnantInwardService(getWorkspaceId(req), req.body);
    return res.status(201).json({
      success: true,
      message: "Inward entry added successfully.",
      data,
    });
  } catch (error) {
    next(error);
  }
};

export const updateRemnantInwardQty = async (req, res, next) => {
  try {
    const data = await updateRemnantInwardQtyService(
      req.params.id,
      getWorkspaceId(req),
      req.body?.qty
    );
    return res.status(200).json({
      success: true,
      message: "Inward quantity updated.",
      data,
    });
  } catch (error) {
    next(error);
  }
};

export const deleteRemnantInward = async (req, res, next) => {
  try {
    await deleteRemnantInwardService(req.params.id, getWorkspaceId(req));
    return res.status(200).json({
      success: true,
      message: "Inward entry deleted.",
    });
  } catch (error) {
    next(error);
  }
};

export const listRemnantOutwards = async (req, res, next) => {
  try {
    const data = await findRemnantOutwardsService(getWorkspaceId(req), req.query);
    return res.status(200).json({ success: true, data });
  } catch (error) {
    next(error);
  }
};

export const createRemnantOutward = async (req, res, next) => {
  try {
    const data = await createRemnantOutwardService(getWorkspaceId(req), req.body);
    return res.status(201).json({
      success: true,
      message: "Outward entry saved successfully.",
      data,
    });
  } catch (error) {
    next(error);
  }
};

export const updateRemnantOutwardQty = async (req, res, next) => {
  try {
    const data = await updateRemnantOutwardQtyService(
      req.params.id,
      getWorkspaceId(req),
      req.body?.qty
    );
    return res.status(200).json({
      success: true,
      message: "Outward quantity updated.",
      data,
    });
  } catch (error) {
    next(error);
  }
};

export const deleteRemnantOutward = async (req, res, next) => {
  try {
    await deleteRemnantOutwardService(req.params.id, getWorkspaceId(req));
    return res.status(200).json({
      success: true,
      message: "Outward entry deleted.",
    });
  } catch (error) {
    next(error);
  }
};
