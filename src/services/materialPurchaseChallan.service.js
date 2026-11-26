import ExcelJS from "exceljs";
import {
  getNextMaterialPurchaseChallanNoRepo,
  createMaterialPurchaseChallanRepo,
  findMaterialPurchaseChallansRepo,
  findMaterialPurchaseChallanByIdRepo,
  findSupplierPendingMaterialOrdersRepo,
  findSupplierPartySkusRepo,
  updateMaterialPurchaseChallanRepo,
  deleteMaterialPurchaseChallanRepo,
} from "../repositories/materialPurchaseChallan.repository.js";

export const getNextMaterialPurchaseChallanNoService = async (userId) => {
  return await getNextMaterialPurchaseChallanNoRepo(userId);
};

export const createMaterialPurchaseChallanService = async (userId, data) => {
  let challanNo = data.challanNo ? String(data.challanNo).trim() : "";
  if (!challanNo) {
    challanNo = await getNextMaterialPurchaseChallanNoRepo(userId);
  }
  const items = Array.isArray(data.items) ? data.items : [];
  return await createMaterialPurchaseChallanRepo(userId, { ...data, challanNo }, items);
};

export const findMaterialPurchaseChallansService = async (userId, filters = {}) => {
  return await findMaterialPurchaseChallansRepo(userId, filters);
};

export const findMaterialPurchaseChallanByIdService = async (id, userId) => {
  const challan = await findMaterialPurchaseChallanByIdRepo(id, userId);
  if (!challan) throw new Error("Material Purchase Challan not found.");
  return challan;
};

export const findSupplierPendingMaterialOrdersService = async (userId, supplierId) => {
  return await findSupplierPendingMaterialOrdersRepo(userId, supplierId);
};

export const findSupplierPartySkusService = async (userId, supplierId) => {
  return await findSupplierPartySkusRepo(userId, supplierId);
};

export const updateMaterialPurchaseChallanService = async (id, userId, data) => {
  const items = Array.isArray(data.items) ? data.items : undefined;
  return await updateMaterialPurchaseChallanRepo(id, userId, data, items);
};

export const deleteMaterialPurchaseChallanService = async (id, userId) => {
  return await deleteMaterialPurchaseChallanRepo(id, userId);
};

export const exportMaterialPurchaseChallansToExcel = async (userId, filters = {}) => {
  const { challans } = await findMaterialPurchaseChallansRepo(userId, {
    ...filters,
    page: 1,
    limit: 5000,
  });

  const workbook = new ExcelJS.Workbook();
  const worksheet = workbook.addWorksheet("Material Purchase Challans");

  worksheet.columns = [
    { header: "No.", key: "no", width: 8 },
    { header: "Challan No.", key: "challanNo", width: 20 },
    { header: "Date", key: "date", width: 14 },
    { header: "Party", key: "party", width: 28 },
    { header: "Contact No.", key: "contactNo", width: 16 },
    { header: "Party Challan No.", key: "partyChallanNo", width: 18 },
    { header: "Total Qty", key: "totalQty", width: 14 },
    { header: "Challan For", key: "challanFor", width: 14 },
    { header: "Prepared By", key: "preparedBy", width: 16 },
    { header: "Status", key: "status", width: 14 },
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

  challans.forEach((ch, index) => {
    const d = ch.challanDate ? new Date(ch.challanDate) : null;
    worksheet.addRow({
      no: index + 1,
      challanNo: ch.challanNo || "",
      date: d ? d.toISOString().split("T")[0] : "",
      party: ch.supplier?.partyName || ch.supplierName || "",
      contactNo: ch.contactNo || ch.supplier?.phone || "",
      partyChallanNo: ch.partyChallanNo || "",
      totalQty: ch.totalReceivedQty || 0,
      challanFor: ch.challanFor || "Purchase",
      preparedBy: ch.preparedBy || "",
      status: ch.invoiceStatus || "Pending",
    });
  });

  return await workbook.xlsx.writeBuffer();
};
