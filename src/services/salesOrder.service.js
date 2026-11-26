import ExcelJS from "exceljs";
import {
  getNextSalesOrderNoRepo,
  createSalesOrderRepo,
  findSalesOrdersRepo,
  findSalesOrderByIdRepo,
  updateSalesOrderRepo,
  updateSalesOrderFulfillmentRepo,
  deleteSalesOrderRepo,
} from "../repositories/salesOrder.repository.js";

export const getNextSalesOrderNoService = async (userId) => {
  return await getNextSalesOrderNoRepo(userId);
};

export const createSalesOrderService = async (userId, payload) => {
  const { items = [], ...data } = payload;
  if (!data.partyName || !String(data.partyName).trim()) {
    throw new Error("Party Name is required.");
  }
  if (!Array.isArray(items) || items.length === 0) {
    throw new Error("At least one product row is required.");
  }
  if (!data.orderNo || !String(data.orderNo).trim()) {
    data.orderNo = await getNextSalesOrderNoRepo(userId);
  }
  return await createSalesOrderRepo(userId, data, items);
};

export const getSalesOrdersService = async (userId, filters) => {
  return await findSalesOrdersRepo(userId, filters);
};

export const getSalesOrderByIdService = async (id, userId) => {
  const order = await findSalesOrderByIdRepo(id, userId);
  if (!order) throw new Error("Sales Order not found.");
  return order;
};

export const updateSalesOrderService = async (id, userId, payload) => {
  const { items = [], ...data } = payload;
  if (!Array.isArray(items) || items.length === 0) {
    throw new Error("At least one product row is required.");
  }
  return await updateSalesOrderRepo(id, userId, data, items);
};

export const updateSalesOrderFulfillmentService = async (id, userId, fulfillmentPlan) => {
  return await updateSalesOrderFulfillmentRepo(id, userId, fulfillmentPlan);
};

export const deleteSalesOrderService = async (id, userId) => {
  return await deleteSalesOrderRepo(id, userId);
};

export const exportSalesOrdersToExcel = async (userId, filters) => {
  const { orders } = await findSalesOrdersRepo(userId, { ...filters, limit: 10000 });
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Sales Orders");

  ws.columns = [
    { header: "No.", key: "no", width: 8 },
    { header: "Date", key: "date", width: 14 },
    { header: "Order No.", key: "orderNo", width: 18 },
    { header: "Party", key: "party", width: 28 },
    { header: "Contact No.", key: "contactNo", width: 16 },
    { header: "PO No.", key: "poNo", width: 14 },
    { header: "Order Qty", key: "orderQty", width: 12 },
    { header: "Delivered Qty", key: "deliveredQty", width: 14 },
    { header: "Pending Qty", key: "pendingQty", width: 14 },
    { header: "Total Amount", key: "totalAmount", width: 16 },
    { header: "Delivery Status", key: "deliveryStatus", width: 16 },
    { header: "Exp. Delivery Date", key: "expDeliveryDate", width: 16 },
    { header: "Fulfillment Plan", key: "fulfillmentPlan", width: 16 },
  ];

  orders.forEach((so, idx) => {
    ws.addRow({
      no: idx + 1,
      date: so.orderDate ? new Date(so.orderDate).toISOString().split("T")[0] : "",
      orderNo: so.orderNo,
      party: so.party?.partyName || so.partyName || "",
      contactNo: so.contactNo || so.party?.phone || "",
      poNo: so.poNo || "",
      orderQty: so.orderQty || 0,
      deliveredQty: so.deliveredQty || 0,
      pendingQty: so.pendingQty || 0,
      totalAmount: so.totalAmount || 0,
      deliveryStatus: so.deliveryStatus || "Pending",
      expDeliveryDate: so.expDeliveryDate
        ? new Date(so.expDeliveryDate).toISOString().split("T")[0]
        : "",
      fulfillmentPlan: so.fulfillmentPlan || "Completed",
    });
  });

  ws.getRow(1).font = { bold: true };
  return await wb.xlsx.writeBuffer();
};
