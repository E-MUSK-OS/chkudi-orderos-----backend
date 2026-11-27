import {
  getNextMaterialPurchaseInvoiceNoService,
  createMaterialPurchaseInvoiceService,
  findMaterialPurchaseInvoicesService,
  findMaterialPurchaseInvoiceByIdService,
  findSupplierPendingMaterialChallansService,
  updateMaterialPurchaseInvoiceService,
  deleteMaterialPurchaseInvoiceService,
  exportMaterialPurchaseInvoicesToExcel,
} from "../services/materialPurchaseInvoice.service.js";

export const getNextMaterialPurchaseInvoiceNo = async (req, res, next) => {
  try {
    const nextInvoiceNo = await getNextMaterialPurchaseInvoiceNoService(req.user.id);
    return res.status(200).json({
      success: true,
      data: { nextInvoiceNo },
    });
  } catch (error) {
    next(error);
  }
};

export const createMaterialPurchaseInvoice = async (req, res, next) => {
  try {
    const invoice = await createMaterialPurchaseInvoiceService(req.user.id, req.body);
    return res.status(201).json({
      success: true,
      message: "Material Purchase Invoice created successfully.",
      data: invoice,
    });
  } catch (error) {
    next(error);
  }
};

export const getMaterialPurchaseInvoices = async (req, res, next) => {
  try {
    const result = await findMaterialPurchaseInvoicesService(req.user.id, req.query);
    return res.status(200).json({
      success: true,
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

export const getMaterialPurchaseInvoiceById = async (req, res, next) => {
  try {
    const invoice = await findMaterialPurchaseInvoiceByIdService(req.params.id, req.user.id);
    return res.status(200).json({
      success: true,
      data: invoice,
    });
  } catch (error) {
    next(error);
  }
};

export const getSupplierPendingMaterialChallans = async (req, res, next) => {
  try {
    const challans = await findSupplierPendingMaterialChallansService(
      req.user.id,
      req.params.supplierId
    );
    return res.status(200).json({
      success: true,
      data: challans,
    });
  } catch (error) {
    next(error);
  }
};

export const updateMaterialPurchaseInvoice = async (req, res, next) => {
  try {
    const invoice = await updateMaterialPurchaseInvoiceService(
      req.params.id,
      req.user.id,
      req.body
    );
    return res.status(200).json({
      success: true,
      message: "Material Purchase Invoice updated successfully.",
      data: invoice,
    });
  } catch (error) {
    next(error);
  }
};

export const deleteMaterialPurchaseInvoice = async (req, res, next) => {
  try {
    await deleteMaterialPurchaseInvoiceService(req.params.id, req.user.id);
    return res.status(200).json({
      success: true,
      message: "Material Purchase Invoice deleted successfully.",
    });
  } catch (error) {
    next(error);
  }
};

export const exportMaterialPurchaseInvoicesExcel = async (req, res, next) => {
  try {
    const buffer = await exportMaterialPurchaseInvoicesToExcel(req.user.id, req.query);
    res.setHeader(
      "Content-Type",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    );
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="material-purchase-invoices-${new Date().toISOString().split("T")[0]}.xlsx"`
    );
    return res.send(buffer);
  } catch (error) {
    next(error);
  }
};
