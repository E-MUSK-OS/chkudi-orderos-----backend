import {
  getUploadMappingStoresRepo,
  getUploadMappingsRepo,
  getBlankTemplateBufferRepo,
  getExistingListingsBufferRepo,
  uploadNewMappingsRepo,
  uploadSalesRateRepo,
  createUploadMappingRepo,
  updateUploadMappingRepo,
  deleteUploadMappingRepo,
} from "../repositories/uploadMapping.repository.js";

export const getUploadMappingStoresService = (userId) =>
  getUploadMappingStoresRepo(userId);

export const getUploadMappingsService = (userId, query) =>
  getUploadMappingsRepo(userId, query);

export const getBlankTemplateBufferService = (userId, webstoreId) =>
  getBlankTemplateBufferRepo(userId, webstoreId);

export const getExistingListingsBufferService = (userId, webstoreId) =>
  getExistingListingsBufferRepo(userId, webstoreId);

export const uploadNewMappingsService = (userId, webstoreId, fileBuffer) =>
  uploadNewMappingsRepo(userId, webstoreId, fileBuffer);

export const uploadSalesRateService = (userId, webstoreId, fileBuffer) =>
  uploadSalesRateRepo(userId, webstoreId, fileBuffer);

export const createUploadMappingService = (userId, payload) =>
  createUploadMappingRepo(userId, payload);

export const updateUploadMappingService = (userId, id, payload) =>
  updateUploadMappingRepo(userId, id, payload);

export const deleteUploadMappingService = (userId, id) =>
  deleteUploadMappingRepo(userId, id);
