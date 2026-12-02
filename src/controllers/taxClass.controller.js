import {
  createProductTaxClass,
  createServiceTds,
  deleteProductTaxClass,
  deleteServiceTds,
  getNextProductTaxClassCode,
  getNextServiceTdsCode,
  listProductTaxClasses,
  listServiceTds,
  updateProductTaxClass,
  updateServiceTds,
} from "../repositories/taxClass.repository.js";

// ============================================================================
// PRODUCT TAX CLASS
// ============================================================================

export const getProductTaxClassesController = async (req, res, next) => {
  try {
    const { search = "", page = 1, limit = 20 } = req.query;
    const data = await listProductTaxClasses(req.userId, {
      search: String(search),
      page: Number(page) || 1,
      limit: Number(limit) || 20,
    });
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const getNextProductTaxClassCodeController = async (req, res, next) => {
  try {
    const code = await getNextProductTaxClassCode(req.userId);
    res.json({ success: true, data: { code } });
  } catch (err) {
    next(err);
  }
};

export const createProductTaxClassController = async (req, res, next) => {
  try {
    const name = String(req.body?.name || "").trim();
    if (!name) {
      return res.status(400).json({
        success: false,
        message: "Tax-Class Name is required.",
      });
    }
    const created = await createProductTaxClass(req.userId, req.body);
    res.status(201).json({
      success: true,
      message: "Product tax class created successfully.",
      data: created,
    });
  } catch (err) {
    if (err?.statusCode === 409) {
      return res.status(409).json({ success: false, message: err.message });
    }
    next(err);
  }
};

export const updateProductTaxClassController = async (req, res, next) => {
  try {
    if (req.body?.name !== undefined && !String(req.body.name).trim()) {
      return res.status(400).json({
        success: false,
        message: "Tax-Class Name cannot be empty.",
      });
    }
    const updated = await updateProductTaxClass(req.userId, req.params.id, req.body);
    if (!updated) {
      return res.status(404).json({
        success: false,
        message: "Product tax class not found.",
      });
    }
    res.json({
      success: true,
      message: "Product tax class updated successfully.",
      data: updated,
    });
  } catch (err) {
    if (err?.statusCode === 409) {
      return res.status(409).json({ success: false, message: err.message });
    }
    next(err);
  }
};

export const deleteProductTaxClassController = async (req, res, next) => {
  try {
    const deleted = await deleteProductTaxClass(req.userId, req.params.id);
    if (!deleted) {
      return res.status(404).json({
        success: false,
        message: "Product tax class not found.",
      });
    }
    res.json({
      success: true,
      message: "Product tax class deleted successfully.",
    });
  } catch (err) {
    next(err);
  }
};

// ============================================================================
// SERVICES & TDS
// ============================================================================

export const getServiceTdsController = async (req, res, next) => {
  try {
    const {
      search = "",
      page = 1,
      limit = 20,
      sortField = "nameOfService",
      sortDir = "asc",
    } = req.query;
    const data = await listServiceTds(req.userId, {
      search: String(search),
      page: Number(page) || 1,
      limit: Number(limit) || 20,
      sortField: String(sortField),
      sortDir: String(sortDir),
    });
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const getNextServiceTdsCodeController = async (req, res, next) => {
  try {
    const code = await getNextServiceTdsCode(req.userId);
    res.json({ success: true, data: { code } });
  } catch (err) {
    next(err);
  }
};

export const createServiceTdsController = async (req, res, next) => {
  try {
    const nameOfService = String(req.body?.nameOfService || "").trim();
    if (!nameOfService) {
      return res.status(400).json({
        success: false,
        message: "Service Name is required.",
      });
    }
    const created = await createServiceTds(req.userId, req.body);
    res.status(201).json({
      success: true,
      message: "Service & TDS created successfully.",
      data: created,
    });
  } catch (err) {
    next(err);
  }
};

export const updateServiceTdsController = async (req, res, next) => {
  try {
    if (
      req.body?.nameOfService !== undefined &&
      !String(req.body.nameOfService).trim()
    ) {
      return res.status(400).json({
        success: false,
        message: "Service Name cannot be empty.",
      });
    }
    const updated = await updateServiceTds(req.userId, req.params.id, req.body);
    if (!updated) {
      return res.status(404).json({
        success: false,
        message: "Service & TDS record not found.",
      });
    }
    res.json({
      success: true,
      message: "Service & TDS updated successfully.",
      data: updated,
    });
  } catch (err) {
    next(err);
  }
};

export const deleteServiceTdsController = async (req, res, next) => {
  try {
    const deleted = await deleteServiceTds(req.userId, req.params.id);
    if (!deleted) {
      return res.status(404).json({
        success: false,
        message: "Service & TDS record not found.",
      });
    }
    res.json({
      success: true,
      message: "Service & TDS deleted successfully.",
    });
  } catch (err) {
    next(err);
  }
};
