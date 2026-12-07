import { AppError } from "../utils/AppError.js";
import {
  findProductOpeningStocksRepo,
  upsertProductOpeningStockRepo,
  updateProductOpeningStockByIdRepo,
  deleteProductOpeningStockRepo,
} from "../repositories/productOpeningStock.repository.js";

export const findProductOpeningStocksService = async (userId, query) => {
  return findProductOpeningStocksRepo(userId, query);
};

export const upsertProductOpeningStockService = async (userId, payload) => {
  if (!payload || !payload.sku) {
    throw new AppError("Product SKU is required.", 400);
  }
  return upsertProductOpeningStockRepo(userId, payload);
};

export const updateProductOpeningStockByIdService = async (id, userId, payload) => {
  const updated = await updateProductOpeningStockByIdRepo(id, userId, payload);
  if (!updated) throw new AppError("Product opening stock record not found.", 404);
  return updated;
};

export const deleteProductOpeningStockService = async (id, userId) => {
  const deleted = await deleteProductOpeningStockRepo(id, userId);
  if (!deleted) throw new AppError("Product opening stock record not found.", 404);
  return deleted;
};
