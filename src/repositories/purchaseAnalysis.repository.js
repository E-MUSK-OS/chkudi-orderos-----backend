import prisma from "../config/prisma.js";
import ExcelJS from "exceljs";

const MONTH_FULL_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

function parseDateRange(startDate, endDate) {
  const range = {};
  if (startDate) {
    const raw = String(startDate).trim();
    const ddMmYyyy = raw.match(/^(\d{2})-(\d{2})-(\d{4})$/);
    const d = ddMmYyyy
      ? new Date(`${ddMmYyyy[3]}-${ddMmYyyy[2]}-${ddMmYyyy[1]}T00:00:00.000Z`)
      : new Date(`${raw}T00:00:00.000Z`);
    if (!Number.isNaN(d.getTime())) range.gte = d;
  }
  if (endDate) {
    const raw = String(endDate).trim();
    const ddMmYyyy = raw.match(/^(\d{2})-(\d{2})-(\d{4})$/);
    const d = ddMmYyyy
      ? new Date(`${ddMmYyyy[3]}-${ddMmYyyy[2]}-${ddMmYyyy[1]}T23:59:59.999Z`)
      : new Date(`${raw}T23:59:59.999Z`);
    if (!Number.isNaN(d.getTime())) {
      d.setUTCHours(23, 59, 59, 999);
      range.lte = d;
    }
  }
  return Object.keys(range).length > 0 ? range : null;
}

function formatDdMmYyyy(val) {
  if (!val) return "";
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return "";
  const dd = String(d.getUTCDate()).padStart(2, "0");
  const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
  const yyyy = d.getUTCFullYear();
  return `${dd}-${mm}-${yyyy}`;
}

async function fetchFinishGoodsChallans(userId, filters = {}) {
  const dateRange = parseDateRange(filters.startDate, filters.endDate);
  const where = {
    userId,
    ...(dateRange ? { challanDate: dateRange } : {}),
    ...(filters.supplierName && String(filters.supplierName).trim()
      ? {
          supplierName: {
            contains: String(filters.supplierName).trim(),
            mode: "insensitive",
          },
        }
      : {}),
  };

  return prisma.purchaseChallan.findMany({
    where,
    include: {
      items: true,
    },
    orderBy: { challanDate: "asc" },
  });
}

export async function getPurchaseAnalysisRepo(userId, filters = {}) {
  const tab = String(filters.tab || "party").toLowerCase();
  const challans = await fetchFinishGoodsChallans(userId, filters);

  if (tab === "month") {
    const monthMap = new Map();
    for (const ch of challans) {
      const d = new Date(ch.challanDate);
      if (Number.isNaN(d.getTime())) continue;
      const key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
      const label = `${MONTH_FULL_NAMES[d.getUTCMonth()]}-${d.getUTCFullYear()}`;
      const existing = monthMap.get(key) || { key, label, value: 0 };
      const qtySum = (ch.items || []).reduce(
        (sum, item) => sum + Number(item.receivedQty || 0),
        0
      );
      existing.value += qtySum;
      monthMap.set(key, existing);
    }

    const chartData = Array.from(monthMap.values()).sort((a, b) =>
      a.key.localeCompare(b.key)
    );
    return { tab: "month", chartData };
  }

  if (tab === "sku") {
    const skuMap = new Map();
    for (const ch of challans) {
      for (const item of ch.items || []) {
        const sku = String(item.sku || item.name || "UNKNOWN").trim();
        const existing = skuMap.get(sku) || {
          label: sku,
          productName: item.name || sku,
          value: 0,
        };
        existing.value += Number(item.receivedQty || 0);
        skuMap.set(sku, existing);
      }
    }

    const chartData = Array.from(skuMap.values()).sort((a, b) =>
      a.label.localeCompare(b.label)
    );
    return { tab: "sku", chartData };
  }

  // tab === "party"
  const partyMap = new Map();
  for (const ch of challans) {
    const party = String(ch.supplierName || "Unknown").trim();
    const qtySum = (ch.items || []).reduce(
      (sum, item) => sum + Number(item.receivedQty || 0),
      0
    );
    const existing = partyMap.get(party) || { label: party, value: 0 };
    existing.value += qtySum;
    partyMap.set(party, existing);
  }

  const chartData = Array.from(partyMap.values());
  return { tab: "party", chartData };
}

export async function exportPurchaseAnalysisExcelRepo(userId, filters = {}) {
  const result = await getPurchaseAnalysisRepo(userId, filters);
  const tab = String(filters.tab || "party").toLowerCase();

  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Purchase Analysis");

  if (tab === "party") {
    ws.columns = [
      { header: "PartyName", key: "label", width: 38 },
      { header: "Units", key: "value", width: 14 },
    ];

    let totalUnits = 0;
    (result.chartData || []).forEach((item) => {
      const val = Number(item.value || 0);
      totalUnits += val;
      ws.addRow({
        label: item.label || "",
        value: val,
      });
    });

    const totalRow = ws.addRow({
      label: "Total",
      value: totalUnits,
    });
    totalRow.font = { bold: true };
  } else if (tab === "month") {
    ws.columns = [
      { header: "SrNo", key: "srNo", width: 10 },
      { header: "MonthName", key: "label", width: 24 },
      { header: "Units", key: "value", width: 14 },
    ];

    let totalUnits = 0;
    (result.chartData || []).forEach((item, idx) => {
      const val = Number(item.value || 0);
      totalUnits += val;
      ws.addRow({
        srNo: idx + 1,
        label: item.label || "",
        value: val,
      });
    });

    const totalRow = ws.addRow({
      srNo: "",
      label: "Total",
      value: totalUnits,
    });
    totalRow.font = { bold: true };
  } else {
    ws.columns = [
      { header: "ProductSKU", key: "label", width: 38 },
      { header: "Units", key: "value", width: 14 },
    ];

    let totalUnits = 0;
    (result.chartData || []).forEach((item) => {
      const val = Number(item.value || 0);
      totalUnits += val;
      ws.addRow({
        label: item.label || "",
        value: val,
      });
    });

    const totalRow = ws.addRow({
      label: "Total",
      value: totalUnits,
    });
    totalRow.font = { bold: true };
  }

  const headerRow = ws.getRow(1);
  headerRow.font = { bold: true, color: { argb: "FFFFFFFF" } };
  headerRow.fill = {
    type: "pattern",
    pattern: "solid",
    fgColor: { argb: "FF4472C4" },
  };

  return wb.xlsx.writeBuffer();
}

export async function exportReceivedChallansExcelRepo(userId, filters = {}) {
  const challans = await fetchFinishGoodsChallans(userId, filters);
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Received Challans");

  ws.columns = [
    { header: "SrNo", key: "srNo", width: 10 },
    { header: "ChallanFor", key: "challanFor", width: 14 },
    { header: "SupplierName", key: "supplierName", width: 32 },
    { header: "ContactNo", key: "contactNo", width: 16 },
    { header: "ReceivedChallanNo", key: "receivedChallanNo", width: 22 },
    { header: "ChallanDate", key: "challanDate", width: 15 },
    { header: "ProductSKU", key: "productSku", width: 34 },
    { header: "HSNCode", key: "hsnCode", width: 14 },
    { header: "Qty", key: "qty", width: 10 },
    { header: "Rate", key: "rate", width: 12 },
    { header: "Amount", key: "amount", width: 14 },
    { header: "Remarks", key: "remarks", width: 24 },
    { header: "PreparedBy", key: "preparedBy", width: 16 },
  ];

  let srNo = 1;
  for (const ch of challans) {
    for (const item of ch.items || []) {
      ws.addRow({
        srNo: srNo++,
        challanFor: ch.challanFor || "Purchase",
        supplierName: ch.supplierName || "",
        contactNo: ch.contactNo || "-",
        receivedChallanNo: ch.partyChallanNo || ch.challanNo || "",
        challanDate: formatDdMmYyyy(ch.challanDate),
        productSku: item.sku || "",
        hsnCode: "",
        qty: Number(item.receivedQty || 0),
        rate: Number(item.rate || 0),
        amount: Number(item.amount || 0),
        remarks: item.remarks || "",
        preparedBy: ch.preparedBy || "",
      });
    }
  }

  const headerRow = ws.getRow(1);
  headerRow.font = { bold: true, color: { argb: "FFFFFFFF" } };
  headerRow.fill = {
    type: "pattern",
    pattern: "solid",
    fgColor: { argb: "FF4472C4" },
  };

  return wb.xlsx.writeBuffer();
}
