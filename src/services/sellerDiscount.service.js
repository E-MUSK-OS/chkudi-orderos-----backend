import {
  getSellerDiscountsRepo,
  createSellerDiscountRepo,
  updateSellerDiscountRepo,
  deleteSellerDiscountRepo,
} from "../repositories/sellerDiscount.repository.js";

export const getSellerDiscountsService = (userId) =>
  getSellerDiscountsRepo(userId);

export const createSellerDiscountService = (userId, payload) =>
  createSellerDiscountRepo(userId, payload);

export const updateSellerDiscountService = (userId, id, payload) =>
  updateSellerDiscountRepo(userId, id, payload);

export const deleteSellerDiscountService = (userId, id) =>
  deleteSellerDiscountRepo(userId, id);
