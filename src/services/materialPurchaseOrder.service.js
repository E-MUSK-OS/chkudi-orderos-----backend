import ExcelJS from "exceljs";
import {
  getNextMaterialPurchaseOrderNoRepo,
  createMaterialPurchaseOrderRepo,
  findMaterialPurchaseOrdersRepo,
  findMaterialPurchaseOrderByIdRepo,
  updateMaterialPurchaseOrderRepo,
  deleteMaterialPurchaseOrderRepo,
} from "../repositories/materialPurchaseOrder.repository.js";

export const getNextMaterialPurchaseOrderNoService = async (userId) => {
  return await getNextMaterialPurchaseOrderNoRepo(userId);
};

export const createMaterialPurchaseOrderService = async (userId, data) => {
  let orderNo = data.orderNo ? String(data.orderNo).trim() : "";
  if (!orderNo) {
    orderNo = await getNextMaterialPurchaseOrderNoRepo(userId);
  }
  const items = Array.isArray(data.items) ? data.items : [];
  return await createMaterialPurchaseOrderRepo(userId, { ...data, orderNo }, items);
};

export const findMaterialPurchaseOrdersService = async (userId, filters = {}) => {
  return await findMaterialPurchaseOrdersRepo(userId, filters);
};

export const findMaterialPurchaseOrderByIdService = async (id, userId) => {
  const order = await findMaterialPurchaseOrderByIdRepo(id, userId);
  if (!order) {
    throw new Error("Material Purchase Order not found.");
  }
  return order;
};

export const updateMaterialPurchaseOrderService = async (id, userId, data) => {
  const existing = await findMaterialPurchaseOrderByIdRepo(id, userId);
  if (!existing) {
    throw new Error("Material Purchase Order not found.");
  }
  const items = Array.isArray(data.items) ? data.items : undefined;
  return await updateMaterialPurchaseOrderRepo(id, userId, data, items);
};

export const deleteMaterialPurchaseOrderService = async (id, userId) => {
  const existing = await findMaterialPurchaseOrderByIdRepo(id, userId);
  if (!existing) {
    throw new Error("Material Purchase Order not found.");
  }
  return await deleteMaterialPurchaseOrderRepo(id, userId);
};

export const exportMaterialPurchaseOrdersToExcel = async (userId, filters = {}) => {
  const { orders } = await findMaterialPurchaseOrdersRepo(userId, {
    ...filters,
    page: 1,
    limit: 5000,
  });

  const workbook = new ExcelJS.Workbook();
  const worksheet = workbook.addWorksheet("Material Purchase Orders");

  worksheet.columns = [
    { header: "No.", key: "no", width: 8 },
    { header: "Date", key: "date", width: 14 },
    { header: "Order No.", key: "orderNo", width: 20 },
    { header: "Party", key: "party", width: 28 },
    { header: "Contact No.", key: "contactNo", width: 16 },
    { header: "Order Qty.", key: "orderQty", width: 14 },
    { header: "Received Qty.", key: "receivedQty", width: 14 },
    { header: "Pending Qty.", key: "pendingQty", width: 14 },
    { header: "Total Amount", key: "totalAmount", width: 16 },
    { header: "Status", key: "status", width: 14 },
    { header: "PO Days", key: "poDays", width: 12 },
  ];

  worksheet.getRow(1).eachCell((cell) => {
    cell.font = { bold: true, color: { argb: "FF6A4D1D" } };
    cell.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FFFEFAEE" },
    };
    cell.alignment = { vertical: "middle", horizontal: "center" };
  });

  const now = Date.now();
  orders.forEach((ord, index) => {
    const orderDate = ord.orderDate ? new Date(ord.orderDate) : null;
    const poDays =
      ord.poDays ||
      (orderDate ? Math.max(0, Math.floor((now - orderDate.getTime()) / (1000 * 60 * 60 * 24))) : 0);

    worksheet.addRow({
      no: index + 1,
      date: orderDate ? orderDate.toISOString().split("T")[0] : "",
      orderNo: ord.orderNo || "",
      party: ord.supplier?.partyName || ord.supplierName || "",
      contactNo: ord.contactNo || ord.supplier?.phone || "",
      orderQty: ord.totalOrderedQty || 0,
      receivedQty: ord.totalReceivedQty || 0,
      pendingQty: ord.totalPendingQty || 0,
      totalAmount: ord.totalAmount || 0,
      status: ord.status || "Pending",
      poDays,
    });
  });

  return await workbook.xlsx.writeBuffer();
};
