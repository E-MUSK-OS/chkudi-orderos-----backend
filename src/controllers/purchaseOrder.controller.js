import {
  getNextPurchaseOrderNoService,
  createPurchaseOrderService,
  findPurchaseOrdersService,
  findPurchaseOrderByIdService,
  updatePurchaseOrderService,
  deletePurchaseOrderService,
  exportPurchaseOrdersToExcel,
} from "../services/purchaseOrder.service.js";

export const getNextPurchaseOrderNo = async (req, res, next) => {
  try {
    const nextNo = await getNextPurchaseOrderNoService(req.user.id);
    return res.status(200).json({
      success: true,
      data: { nextOrderNo: nextNo },
    });
  } catch (error) {
    next(error);
  }
};

export const createPurchaseOrder = async (req, res, next) => {
  try {
    const order = await createPurchaseOrderService(req.user.id, req.body);
    return res.status(201).json({
      success: true,
      message: "Purchase Order created successfully.",
      data: order,
    });
  } catch (error) {
    next(error);
  }
};

export const getPurchaseOrders = async (req, res, next) => {
  try {
    const result = await findPurchaseOrdersService(req.user.id, req.query);
    return res.status(200).json({
      success: true,
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

export const getPurchaseOrderById = async (req, res, next) => {
  try {
    const order = await findPurchaseOrderByIdService(req.params.id, req.user.id);
    return res.status(200).json({
      success: true,
      data: order,
    });
  } catch (error) {
    next(error);
  }
};

export const updatePurchaseOrder = async (req, res, next) => {
  try {
    const order = await updatePurchaseOrderService(req.params.id, req.user.id, req.body);
    return res.status(200).json({
      success: true,
      message: "Purchase Order updated successfully.",
      data: order,
    });
  } catch (error) {
    next(error);
  }
};

export const deletePurchaseOrder = async (req, res, next) => {
  try {
    await deletePurchaseOrderService(req.params.id, req.user.id);
    return res.status(200).json({
      success: true,
      message: "Purchase Order deleted successfully.",
    });
  } catch (error) {
    next(error);
  }
};

export const exportPurchaseOrdersExcel = async (req, res, next) => {
  try {
    const workbook = await exportPurchaseOrdersToExcel(req.user.id, req.query);
    const dateStr = new Date().toISOString().split("T")[0];
    const filename = `Purchase_Orders_${dateStr}.xlsx`;

    res.setHeader(
      "Content-Type",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    );
    res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);

    await workbook.xlsx.write(res);
    res.end();
  } catch (error) {
    next(error);
  }
};
