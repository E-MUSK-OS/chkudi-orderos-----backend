import { AppError } from "../utils/AppError.js";
import {
  findRemnantInwardsRepo,
  findRemnantBasketsRepo,
  createRemnantBasketRepo,
  toggleRemnantBasketFullRepo,
  createRemnantInwardRepo,
  updateRemnantInwardQtyRepo,
  deleteRemnantInwardRepo,
  findRemnantOutwardsRepo,
  createRemnantOutwardRepo,
  updateRemnantOutwardQtyRepo,
  deleteRemnantOutwardRepo,
} from "../repositories/remnantManagement.repository.js";

export const findRemnantInwardsService = async (userId, query) => {
  return findRemnantInwardsRepo(userId, query);
};

export const findRemnantBasketsService = async (userId, query) => {
  return findRemnantBasketsRepo(userId, query);
};

export const createRemnantBasketService = async (userId, payload) => {
  if (!payload?.basketName || !String(payload.basketName).trim()) {
    throw new AppError("Basket name is required.", 400);
  }
  return createRemnantBasketRepo(userId, payload);
};

export const toggleRemnantBasketFullService = async (id, userId, isFull) => {
  const updated = await toggleRemnantBasketFullRepo(id, userId, isFull);
  if (!updated) throw new AppError("Basket not found.", 404);
  return updated;
};

export const createRemnantInwardService = async (userId, payload) => {
  if (!payload?.basketId || !payload?.sku) {
    throw new AppError("Basket and Material SKU are required.", 400);
  }
  const created = await createRemnantInwardRepo(userId, payload);
  if (!created) throw new AppError("Basket not found.", 404);
  return created;
};

export const updateRemnantInwardQtyService = async (id, userId, qty) => {
  const numQty = Number(qty);
  if (Number.isNaN(numQty) || numQty < 0) {
    throw new AppError("Valid quantity is required.", 400);
  }
  const updated = await updateRemnantInwardQtyRepo(id, userId, numQty);
  if (!updated) throw new AppError("Remnant inward record not found.", 404);
  return updated;
};

export const deleteRemnantInwardService = async (id, userId) => {
  const deleted = await deleteRemnantInwardRepo(id, userId);
  if (!deleted) throw new AppError("Remnant inward record not found.", 404);
  return deleted;
};

export const findRemnantOutwardsService = async (userId, query) => {
  return findRemnantOutwardsRepo(userId, query);
};

export const createRemnantOutwardService = async (userId, payload) => {
  if (!payload?.basketId || !Array.isArray(payload?.entries) || payload.entries.length === 0) {
    throw new AppError("Basket and outward items are required.", 400);
  }
  const created = await createRemnantOutwardRepo(userId, payload);
  if (!created) throw new AppError("Basket not found.", 404);
  return created;
};

export const updateRemnantOutwardQtyService = async (id, userId, qty) => {
  const numQty = Number(qty);
  if (Number.isNaN(numQty) || numQty < 0) {
    throw new AppError("Valid quantity is required.", 400);
  }
  const updated = await updateRemnantOutwardQtyRepo(id, userId, numQty);
  if (!updated) throw new AppError("Remnant outward record not found.", 404);
  return updated;
};

export const deleteRemnantOutwardService = async (id, userId) => {
  const deleted = await deleteRemnantOutwardRepo(id, userId);
  if (!deleted) throw new AppError("Remnant outward record not found.", 404);
  return deleted;
};
