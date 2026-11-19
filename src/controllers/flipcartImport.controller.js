import {
  importFlipcartFromExcelService,
  getFlipcartImportsService,
  deleteFlipcartImportService,
  updateFlipcartImportService,
  clearFlipcartImportsService,
  createFlipcartImportService,
} from "../services/flipcartImport.service.js";
import { resolveSkusAcrossTables } from "../repositories/flipcartImport.repository.js";

/**
 * Import Flipcart FSN list from Excel file
 */
export const importFlipcartFromExcel = async (req, res, next) => {
  try {
    const userId = req.user.id;
    const fileBuffer = req.file?.buffer;

    const result = await importFlipcartFromExcelService(userId, fileBuffer);

    res.status(201).json({
      success: true,
      message: `${result.itemsCreated} Flipcart record(s) imported successfully.`,
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Get all Flipcart imports for user
 */
export const getFlipcartImports = async (req, res, next) => {
  try {
    const userId = req.user.id;
    const actualId = req.user.actualId;
    const userIds = Array.from(new Set([userId, actualId].filter(Boolean)));
    const { search } = req.query;

    const result = await getFlipcartImportsService(userIds, { search });

    res.status(200).json({
      success: true,
      data: result.items,
      total: result.total,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Update single Flipcart import
 */
export const updateFlipcartImport = async (req, res, next) => {
  try {
    const userId = req.user.id;
    const { id } = req.params;
    const { fsn, sku, rackAddress } = req.body;

    await updateFlipcartImportService(id, userId, {
      fsn,
      sku,
      rackAddress,
    });

    res.status(200).json({
      success: true,
      message: "Flipcart record updated successfully.",
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Delete single Flipcart import
 */
export const deleteFlipcartImport = async (req, res, next) => {
  try {
    const userId = req.user.id;
    const { id } = req.params;

    await deleteFlipcartImportService(id, userId);

    res.status(200).json({
      success: true,
      message: "Flipcart record deleted successfully.",
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Clear all Flipcart imports
 */
export const clearFlipcartImports = async (req, res, next) => {
  try {
    const userId = req.user.id;

    await clearFlipcartImportsService(userId);

    res.status(200).json({
      success: true,
      message: "All Flipcart records cleared successfully.",
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Create single Flipcart import
 */
export const createFlipcartImport = async (req, res, next) => {
  try {
    const userId = req.user.id;
    const { fsn, sku, rackAddress } = req.body;

    const result = await createFlipcartImportService(userId, {
      fsn,
      sku,
      rackAddress,
    });

    res.status(201).json({
      success: true,
      message: "Flipcart record saved successfully.",
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Fast resolution of batch SKUs
 * POST /api/flipcart-imports/resolve-skus
 */
export const resolveSkusController = async (req, res, next) => {
  try {
    const userId = req.user.id;
    const actualId = req.user.actualId;
    const userIds = Array.from(new Set([userId, actualId].filter(Boolean)));
    const { skus } = req.body;

    const mappings = await resolveSkusAcrossTables(userIds, skus);

    res.status(200).json({
      success: true,
      data: mappings,
      count: mappings.length,
    });
  } catch (error) {
    next(error);
  }
};
