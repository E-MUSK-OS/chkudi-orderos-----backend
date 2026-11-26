import {
  getNextMaterialPurchaseOrderNoService,
  createMaterialPurchaseOrderService,
  findMaterialPurchaseOrdersService,
  findMaterialPurchaseOrderByIdService,
  updateMaterialPurchaseOrderService,
  deleteMaterialPurchaseOrderService,
  exportMaterialPurchaseOrdersToExcel,
} from "../services/materialPurchaseOrder.service.js";

export const getNextMaterialPurchaseOrderNo = async (req, res, next) => {
  try {
    const nextNo = await getNextMaterialPurchaseOrderNoService(req.user.id);
    return res.status(200).json({
      success: true,
      data: { nextOrderNo: nextNo },
    });
  } catch (error) {
    next(error);
  }
};

export const createMaterialPurchaseOrder = async (req, res, next) => {
  try {
    const order = await createMaterialPurchaseOrderService(req.user.id, req.body);
    return res.status(201).json({
      success: true,
      message: "Material Purchase Order created successfully.",
      data: order,
    });
  } catch (error) {
    next(error);
  }
};

export const getMaterialPurchaseOrders = async (req, res, next) => {
  try {
    const result = await findMaterialPurchaseOrdersService(req.user.id, req.query);
    return res.status(200).json({
      success: true,
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

export const getMaterialPurchaseOrderById = async (req, res, next) => {
  try {
    const order = await findMaterialPurchaseOrderByIdService(req.params.id, req.user.id);
    return res.status(200).json({
      success: true,
      data: order,
    });
  } catch (error) {
    next(error);
  }
};

export const updateMaterialPurchaseOrder = async (req, res, next) => {
  try {
    const order = await updateMaterialPurchaseOrderService(req.params.id, req.user.id, req.body);
    return res.status(200).json({
      success: true,
      message: "Material Purchase Order updated successfully.",
      data: order,
    });
  } catch (error) {
    next(error);
  }
};

export const deleteMaterialPurchaseOrder = async (req, res, next) => {
  try {
    await deleteMaterialPurchaseOrderService(req.params.id, req.user.id);
    return res.status(200).json({
      success: true,
      message: "Material Purchase Order deleted successfully.",
    });
  } catch (error) {
    next(error);
  }
};

export const exportMaterialPurchaseOrdersExcel = async (req, res, next) => {
  try {
    const buffer = await exportMaterialPurchaseOrdersToExcel(req.user.id, req.query);
    res.setHeader(
      "Content-Type",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    );
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="material-purchase-orders-${new Date().toISOString().split("T")[0]}.xlsx"`
    );
    return res.send(buffer);
  } catch (error) {
    next(error);
  }
};
