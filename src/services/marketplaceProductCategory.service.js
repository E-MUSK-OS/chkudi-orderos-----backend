import {
  getMarketplaceProductCategoriesRepo,
  createMarketplaceProductCategoryRepo,
  updateMarketplaceProductCategoryRepo,
  deleteMarketplaceProductCategoryRepo,
} from "../repositories/marketplaceProductCategory.repository.js";

export const getMarketplaceProductCategoriesService = (userId, marketplaceName) =>
  getMarketplaceProductCategoriesRepo(userId, marketplaceName);

export const createMarketplaceProductCategoryService = (userId, payload) =>
  createMarketplaceProductCategoryRepo(userId, payload);

export const updateMarketplaceProductCategoryService = (userId, id, payload) =>
  updateMarketplaceProductCategoryRepo(userId, id, payload);

export const deleteMarketplaceProductCategoryService = (userId, id) =>
  deleteMarketplaceProductCategoryRepo(userId, id);
