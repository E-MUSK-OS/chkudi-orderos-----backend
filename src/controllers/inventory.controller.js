import {
  getInventoriesService,
  getCountCatalogService,
  getCountStockService,
  getInventoryByIdService,
  updateInventoryService,
  adjustInventoryService,
  deleteInventoryService,
  exportInventoryService,
  importInventoryService,
  uploadCurrentStockFromExcelService,
} from "../services/inventory.service.js";
import {
  getActiveCountSessionService,
  startCountSessionService,
  recordCountSessionVariantService,
  completeCountSessionService,
  getCountSessionsReportService,
  deleteCountSessionService,
} from "../services/stockCountSession.service.js";

import {
  updateInventorySchema,
  adjustInventorySchema,
} from "../validations/inventory.validation.js";

// ==================================================================================
// ============================== GET INVENTORIES ===================================
// ==================================================================================

export const getCountCatalog = async (req, res, next) => {
  try {
    const data = await getCountCatalogService(req.user.id);
    res.json({ success: true, data });
  } catch (error) {
    next(error);
  }
};

export const getCountStock = async (req, res, next) => {
  try {
    const { inventories, pagination } = await getCountStockService(
      req.user.id, req.query.warehouseId, req.query.page,
    );
    res.json({ success: true, data: inventories, pagination });
  } catch (error) {
    next(error);
  }
};

export const getInventories = async (req, res, next) => {
  try {
    // const result = await getInventoriesService({
    //   userId: req.user.id,
    //   page: req.query.page,
    //   limit: req.query.limit,
    //   search: req.query.search,
    //   productId: req.query.productId,
    //   variantStatus:
    //     req.query.variantStatus !== undefined
    //       ? req.query.variantStatus === "true"
    //       : undefined,
    //   sortBy: req.query.sortBy,
    //   sortOrder: req.query.sortOrder,
    // });

    const result = await getInventoriesService({
      userId: req.user.id,
      warehouseId: req.query.warehouseId,
      marketplace: req.query.marketplace,
      page: req.query.page,
      limit: req.query.limit,
      search: req.query.search,
      productId: req.query.productId,
      variantStatus:
        req.query.variantStatus !== undefined
          ? req.query.variantStatus === "true"
          : undefined,
      sortBy: req.query.sortBy,
      sortOrder: req.query.sortOrder,
    });

    return res.status(200).json({
      success: true,
      message: "Inventories fetched successfully.",
      data: result.inventories,
      pagination: result.pagination,
    });
  } catch (error) {
    next(error);
  }
};

// ==================================================================================
// =========================== GET INVENTORY BY ID ==================================
// ==================================================================================

export const getInventoryById = async (req, res, next) => {
  try {
    const inventory = await getInventoryByIdService(req.params.id, req.user.id);

    return res.status(200).json({
      success: true,
      message: "Inventory fetched successfully.",
      data: inventory,
    });
  } catch (error) {
    next(error);
  }
};

// ==================================================================================
// ============================= UPDATE INVENTORY ===================================
// ==================================================================================

export const updateInventory = async (req, res, next) => {
  try {
    const data = updateInventorySchema.parse(req.body);

    const inventory = await updateInventoryService(
      req.params.id,
      req.user.id,
      data,
    );

    return res.status(200).json({
      success: true,
      message: "Inventory updated successfully.",
      data: inventory,
    });
  } catch (error) {
    next(error);
  }
};

// ==================================================================================
// ============================= ADJUST INVENTORY ===================================
// ==================================================================================

export const adjustInventory = async (req, res, next) => {
  try {
    const data = adjustInventorySchema.parse(req.body);

    const inventory = await adjustInventoryService(
      req.params.id,
      req.user.id,
      data,
    );

    return res.status(200).json({
      success: true,
      message: "Inventory adjusted successfully.",
      data: inventory,
    });
  } catch (error) {
    next(error);
  }
};

// ==================================================================================
// ============================= DELETE INVENTORY ===================================
// ==================================================================================

export const deleteInventory = async (req, res, next) => {
  try {
    const result = await deleteInventoryService(req.params.id, req.user.id);

    return res.status(200).json(result);
  } catch (error) {
    next(error);
  }
};

export const exportInventory = async (req, res, next) => {
  try {
    // const workbook = await exportInventoryService(req.user.id);
    const workbook = await exportInventoryService(
      req.user.id,
      req.query.warehouseId,
    );

    res.setHeader(
      "Content-Type",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    );

    res.setHeader(
      "Content-Disposition",
      'attachment; filename="Inventory.xlsx"',
    );

    await workbook.xlsx.write(res);

    res.end();
  } catch (error) {
    next(error);
  }
};

export const importInventory = async (req, res, next) => {
  try {
    if (!req.file) {
      return res.status(400).json({
        success: false,
        message: "Excel file is required.",
      });
    }

    // const result = await importInventoryService(req.user.id, req.file);
    const result = await importInventoryService(
      req.user.id,
      req.file,
      // req.body.warehouseId,
    );

    return res.status(200).json({
      success: true,
      message: "Inventory imported successfully.",
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

export const uploadCurrentStock = async (req, res, next) => {
  try {
    if (!req.file) {
      return res.status(400).json({
        success: false,
        message: "Excel file is required.",
      });
    }

    const result = await uploadCurrentStockFromExcelService(
      req.user.id,
      req.body?.warehouseId || req.query?.warehouseId || undefined,
      req.file,
    );

    return res.status(200).json({
      success: true,
      message: `Current Stock updated for ${result.updatedCount} inventory record(s).`,
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

export const getActiveCountSession = async (req, res, next) => {
  try {
    const session = await getActiveCountSessionService(
      req.user.id,
      req.actualUserId || req.user.id,
    );
    return res.status(200).json({ success: true, data: session });
  } catch (error) {
    next(error);
  }
};

export const startCountSession = async (req, res, next) => {
  try {
    const session = await startCountSessionService(
      req.user.id,
      req.actualUserId || req.user.id,
      req.body || {},
    );
    return res.status(200).json({
      success: true,
      message: "Stock counting session started.",
      data: session,
    });
  } catch (error) {
    next(error);
  }
};

export const recordCountSessionVariant = async (req, res, next) => {
  try {
    const session = await recordCountSessionVariantService(
      req.user.id,
      req.actualUserId || req.user.id,
      req.params.sessionId,
      req.body || {},
    );
    return res.status(200).json({ success: true, data: session });
  } catch (error) {
    next(error);
  }
};

export const completeCountSession = async (req, res, next) => {
  try {
    const session = await completeCountSessionService(
      req.user.id,
      req.actualUserId || req.user.id,
      req.params.sessionId,
    );
    return res.status(200).json({
      success: true,
      message: "Stock counting session completed.",
      data: session,
    });
  } catch (error) {
    next(error);
  }
};

export const getCountSessionsReport = async (req, res, next) => {
  try {
    const report = await getCountSessionsReportService(
      req.user.id,
      req.query || {},
    );
    return res.status(200).json({ success: true, data: report });
  } catch (error) {
    next(error);
  }
};

export const deleteCountSession = async (req, res, next) => {
  try {
    await deleteCountSessionService(req.user.id, req.params.sessionId);
    return res.status(200).json({
      success: true,
      message: "Stock count report deleted.",
    });
  } catch (error) {
    next(error);
  }
};
