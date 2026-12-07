import { resolveWorkspaceSuperAdminId } from "../utils/workspace.js";
import {
  findProductOpeningStocksService,
  upsertProductOpeningStockService,
  updateProductOpeningStockByIdService,
  deleteProductOpeningStockService,
} from "../services/productOpeningStock.service.js";

const getWorkspaceId = (req) => resolveWorkspaceSuperAdminId(req.user) || req.user.id;

export const listProductOpeningStocks = async (req, res, next) => {
  try {
    const data = await findProductOpeningStocksService(getWorkspaceId(req), req.query);
    return res.status(200).json({ success: true, data });
  } catch (error) {
    next(error);
  }
};

export const saveProductOpeningStock = async (req, res, next) => {
  try {
    const data = await upsertProductOpeningStockService(getWorkspaceId(req), req.body);
    return res.status(201).json({
      success: true,
      message: "Product opening stock saved successfully.",
      data,
    });
  } catch (error) {
    next(error);
  }
};

export const updateProductOpeningStock = async (req, res, next) => {
  try {
    const data = await updateProductOpeningStockByIdService(
      req.params.id,
      getWorkspaceId(req),
      req.body
    );
    return res.status(200).json({
      success: true,
      message: "Product opening stock updated successfully.",
      data,
    });
  } catch (error) {
    next(error);
  }
};

export const deleteProductOpeningStock = async (req, res, next) => {
  try {
    await deleteProductOpeningStockService(req.params.id, getWorkspaceId(req));
    return res.status(200).json({
      success: true,
      message: "Product opening stock removed",
    });
  } catch (error) {
    next(error);
  }
};
