import ExcelJS from "exceljs";
import {
  getNextPurchaseOrderNoRepo,
  createPurchaseOrderRepo,
  findPurchaseOrdersRepo,
  findPurchaseOrderByIdRepo,
  updatePurchaseOrderRepo,
  deletePurchaseOrderRepo,
} from "../repositories/purchaseOrder.repository.js";

export const getNextPurchaseOrderNoService = async (userId) => {
  return await getNextPurchaseOrderNoRepo(userId);
};

export const createPurchaseOrderService = async (userId, data) => {
  let orderNo = data.orderNo ? data.orderNo.trim() : "";
  if (!orderNo) {
    orderNo = await getNextPurchaseOrderNoRepo(userId);
  }

  const items = Array.isArray(data.items) ? data.items : [];
  return await createPurchaseOrderRepo(userId, { ...data, orderNo }, items);
};

export const findPurchaseOrdersService = async (userId, filters = {}) => {
  return await findPurchaseOrdersRepo(userId, filters);
};

export const findPurchaseOrderByIdService = async (id, userId) => {
  const order = await findPurchaseOrderByIdRepo(id, userId);
  if (!order) {
    throw new Error("Purchase Order not found.");
  }
  return order;
};

export const updatePurchaseOrderService = async (id, userId, data) => {
  const existing = await findPurchaseOrderByIdRepo(id, userId);
  if (!existing) {
    throw new Error("Purchase Order not found.");
  }

  const items = Array.isArray(data.items) ? data.items : undefined;
  return await updatePurchaseOrderRepo(id, userId, data, items);
};

export const deletePurchaseOrderService = async (id, userId) => {
  const existing = await findPurchaseOrderByIdRepo(id, userId);
  if (!existing) {
    throw new Error("Purchase Order not found.");
  }
  return await deletePurchaseOrderRepo(id, userId);
};

export const exportPurchaseOrdersToExcel = async (userId, filters = {}) => {
  const { orders } = await findPurchaseOrdersRepo(userId, {
    ...filters,
    page: 1,
    limit: 5000,
  });

  const workbook = new ExcelJS.Workbook();
  const worksheet = workbook.addWorksheet("Purchase Orders");

  worksheet.columns = [
    { header: "No.", key: "no", width: 8 },
    { header: "Order No.", key: "orderNo", width: 18 },
    { header: "Lot No.", key: "lotNo", width: 16 },
    { header: "Product SKU", key: "sku", width: 26 },
    { header: "Date", key: "date", width: 14 },
    { header: "Party", key: "party", width: 28 },
    { header: "Contact No.", key: "contactNo", width: 16 },
    { header: "Order Qty.", key: "orderQty", width: 14 },
    { header: "Received Qty.", key: "receivedQty", width: 14 },
    { header: "Pending Qty.", key: "pendingQty", width: 14 },
    { header: "Total Amount.", key: "totalAmount", width: 16 },
    { header: "Status", key: "status", width: 14 },
    { header: "PO Days", key: "poDays", width: 12 },
  ];

  // Header row styling
  worksheet.getRow(1).eachCell((cell) => {
    cell.font = { bold: true, color: { argb: "FF6A4D1D" } };
    cell.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FFFEFAEE" },
    };
    cell.border = {
      top: { style: "thin", color: { argb: "FFF5E6BE" } },
      bottom: { style: "medium", color: { argb: "FFF5E6BE" } },
      left: { style: "thin", color: { argb: "FFF5E6BE" } },
      right: { style: "thin", color: { argb: "FFF5E6BE" } },
    };
    cell.alignment = { vertical: "middle", horizontal: "center" };
  });

  const now = Date.now();

  orders.forEach((ord, index) => {
    const formattedDate = ord.orderDate
    
      ? new Date(ord.orderDate).toLocaleDateString("en-GB")
      : "-";

    const skus = Array.from(
      new Set(
        (ord.items || [])
          .map((it) => it.sku && it.sku.trim())
          .filter(Boolean)
      )
    ).join(", ") || "-";

    const days = ord.orderDate
      ? Math.max(0, Math.floor((now - new Date(ord.orderDate).getTime()) / (1000 * 60 * 60 * 24)))
      : 0;

    worksheet.addRow({
      no: index + 1,
      orderNo: ord.orderNo,
      lotNo: ord.lotNo || "-",
      sku: skus,
      date: formattedDate,
      party: ord.supplierName,
      contactNo: ord.contactNo || "-",
      orderQty: ord.totalOrderedQty || 0,
      receivedQty: ord.totalReceivedQty || 0,
      pendingQty: ord.totalPendingQty || 0,
      totalAmount: ord.totalAmount || 0,
      status: ord.status || "Pending",
      poDays: `${days} Days`,
    });
  });

  return workbook;
};
