import { AppError } from "../utils/AppError.js";
import {
  findOpeningStocksRepo,
  upsertOpeningStockRepo,
  updateOpeningStockByIdRepo,
  deleteOpeningStockRepo,
} from "../repositories/materialOpeningStock.repository.js";

export const findOpeningStocksService = async (userId, query) => {
  return findOpeningStocksRepo(userId, query);
};

export const upsertOpeningStockService = async (userId, payload) => {
  if (!payload || !payload.sku) {
    throw new AppError("Material SKU is required.", 400);
  }
  return upsertOpeningStockRepo(userId, payload);
};

export const updateOpeningStockByIdService = async (id, userId, payload) => {
  const updated = await updateOpeningStockByIdRepo(id, userId, payload);
  if (!updated) throw new AppError("Opening stock record not found.", 404);
  return updated;
};

export const deleteOpeningStockService = async (id, userId) => {
  const deleted = await deleteOpeningStockRepo(id, userId);
  if (!deleted) throw new AppError("Opening stock record not found.", 404);
  return deleted;
};
