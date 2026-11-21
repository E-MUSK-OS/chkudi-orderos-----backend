import {
  importFlipkartFromExcelService,
  getFlipkartImportsService,
  deleteFlipkartImportService,
  updateFlipkartImportService,
  clearFlipkartImportsService,
  createFlipkartImportService,
} from "../services/flipkartImport.service.js";
import { resolveSkusAcrossTables } from "../repositories/flipkartImport.repository.js";

/**
 * Import Flipkart FSN list from Excel file
 */
export const importFlipkartFromExcel = async (req, res, next) => {
  try {
    const userId = req.user.id;
    const fileBuffer = req.file?.buffer;

    const result = await importFlipkartFromExcelService(userId, fileBuffer);

    res.status(201).json({
      success: true,
      message: `${result.itemsCreated} Flipkart record(s) imported successfully.`,
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Get all Flipkart imports for user
 */
export const getFlipkartImports = async (req, res, next) => {
  try {
    const userId = req.user.id;
    const actualId = req.user.actualId;
    const userIds = Array.from(new Set([userId, actualId].filter(Boolean)));
    const { search } = req.query;

    const result = await getFlipkartImportsService(userIds, { search });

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
 * Update single Flipkart import
 */
export const updateFlipkartImport = async (req, res, next) => {
  try {
    const userId = req.user.id;
    const { id } = req.params;
    const { fsn, sku, rackAddress } = req.body;

    await updateFlipkartImportService(id, userId, {
      fsn,
      sku,
      rackAddress,
    });

    res.status(200).json({
      success: true,
      message: "Flipkart record updated successfully.",
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Delete single Flipkart import
 */
export const deleteFlipkartImport = async (req, res, next) => {
  try {
    const userId = req.user.id;
    const { id } = req.params;

    await deleteFlipkartImportService(id, userId);

    res.status(200).json({
      success: true,
      message: "Flipkart record deleted successfully.",
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Clear all Flipkart imports
 */
export const clearFlipkartImports = async (req, res, next) => {
  try {
    const userId = req.user.id;

    await clearFlipkartImportsService(userId);

    res.status(200).json({
      success: true,
      message: "All Flipkart records cleared successfully.",
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Create single Flipkart import
 */
export const createFlipkartImport = async (req, res, next) => {
  try {
    const userId = req.user.id;
    const { fsn, sku, rackAddress } = req.body;

    const result = await createFlipkartImportService(userId, {
      fsn,
      sku,
      rackAddress,
    });

    res.status(201).json({
      success: true,
      message: "Flipkart record saved successfully.",
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Fast resolution of batch SKUs
 * POST /api/flipkart-imports/resolve-skus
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
