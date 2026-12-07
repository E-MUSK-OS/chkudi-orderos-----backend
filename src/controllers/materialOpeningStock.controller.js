import { resolveWorkspaceSuperAdminId } from "../utils/workspace.js";
import {
  findOpeningStocksService,
  upsertOpeningStockService,
  updateOpeningStockByIdService,
  deleteOpeningStockService,
} from "../services/materialOpeningStock.service.js";

const getWorkspaceId = (req) => resolveWorkspaceSuperAdminId(req.user) || req.user.id;

export const getOpeningStocks = async (req, res, next) => {
  try {
    const result = await findOpeningStocksService(getWorkspaceId(req), req.query);
    return res.status(200).json({
      success: true,
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

export const saveOpeningStock = async (req, res, next) => {
  try {
    const row = await upsertOpeningStockService(getWorkspaceId(req), req.body);
    return res.status(201).json({
      success: true,
      message: "Opening stock saved successfully.",
      data: row,
    });
  } catch (error) {
    next(error);
  }
};

export const updateOpeningStock = async (req, res, next) => {
  try {
    const row = await updateOpeningStockByIdService(
      req.params.id,
      getWorkspaceId(req),
      req.body
    );
    return res.status(200).json({
      success: true,
      message: "Opening stock updated successfully.",
      data: row,
    });
  } catch (error) {
    next(error);
  }
};

export const deleteOpeningStock = async (req, res, next) => {
  try {
    await deleteOpeningStockService(req.params.id, getWorkspaceId(req));
    return res.status(200).json({
      success: true,
      message: "Opening stock deleted successfully.",
    });
  } catch (error) {
    next(error);
  }
};
