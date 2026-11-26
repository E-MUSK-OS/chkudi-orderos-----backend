import {
  getNextSalesOrderNoService,
  createSalesOrderService,
  getSalesOrdersService,
  getSalesOrderByIdService,
  updateSalesOrderService,
  updateSalesOrderFulfillmentService,
  deleteSalesOrderService,
  exportSalesOrdersToExcel,
} from "../services/salesOrder.service.js";

export const getNextSalesOrderNo = async (req, res, next) => {
  try {
    const nextOrderNo = await getNextSalesOrderNoService(req.user.id);
    return res.status(200).json({ success: true, data: { nextOrderNo } });
  } catch (error) {
    next(error);
  }
};

export const createSalesOrder = async (req, res, next) => {
  try {
    const order = await createSalesOrderService(req.user.id, req.body);
    return res.status(201).json({
      success: true,
      message: "Sales Order created successfully",
      data: order,
    });
  } catch (error) {
    next(error);
  }
};

export const getAllSalesOrders = async (req, res, next) => {
  try {
    const { orders, total, page, limit } = await getSalesOrdersService(
      req.user.id,
      req.query
    );
    return res.status(200).json({
      success: true,
      data: orders,
      meta: { total, page, limit },
    });
  } catch (error) {
    next(error);
  }
};

export const getSalesOrderById = async (req, res, next) => {
  try {
    const order = await getSalesOrderByIdService(req.params.id, req.user.id);
    return res.status(200).json({ success: true, data: order });
  } catch (error) {
    next(error);
  }
};

export const updateSalesOrder = async (req, res, next) => {
  try {
    const order = await updateSalesOrderService(req.params.id, req.user.id, req.body);
    return res.status(200).json({
      success: true,
      message: "Sales Order updated successfully",
      data: order,
    });
  } catch (error) {
    next(error);
  }
};

export const updateSalesOrderFulfillment = async (req, res, next) => {
  try {
    const order = await updateSalesOrderFulfillmentService(
      req.params.id,
      req.user.id,
      req.body?.fulfillmentPlan
    );
    return res.status(200).json({
      success: true,
      message: "Fulfillment plan updated successfully",
      data: order,
    });
  } catch (error) {
    next(error);
  }
};

export const deleteSalesOrder = async (req, res, next) => {
  try {
    await deleteSalesOrderService(req.params.id, req.user.id);
    return res.status(200).json({
      success: true,
      message: "Sales Order deleted successfully",
    });
  } catch (error) {
    next(error);
  }
};

export const exportSalesOrders = async (req, res, next) => {
  try {
    const buffer = await exportSalesOrdersToExcel(req.user.id, req.query);
    res.setHeader(
      "Content-Type",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    );
    res.setHeader(
      "Content-Disposition",
      'attachment; filename="sales_orders.xlsx"'
    );
    return res.send(Buffer.from(buffer));
  } catch (error) {
    next(error);
  }
};
