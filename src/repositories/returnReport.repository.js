import prisma from "../config/prisma.js";
import ExcelJS from "exceljs";
import * as XLSX from "xlsx";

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

function buildReturnWhere(userId, filters = {}) {
  const {
    channel,
    webstore,
    startDate,
    endDate,
    search,
    productName,
    category,
    uploadStartDate,
    uploadEndDate,
    transferIn,
    reason,
    includeWarehouseReturns,
    includeAllCompanies,
    returnType,
    state,
  } = filters;

  const where = {};

  const includeAll =
    includeAllCompanies === true ||
    includeAllCompanies === "true" ||
    includeAllCompanies === "1";

  if (!includeAll && userId) {
    where.userId = userId;
  }

  if (channel && channel !== "All" && channel !== "Select Channel") {
    where.marketplaceName = { equals: String(channel).trim(), mode: "insensitive" };
  }

  if (webstore && webstore !== "All" && webstore !== "Select WebStore" && webstore !== "Select Webstore") {
    where.webstoreName = { equals: String(webstore).trim(), mode: "insensitive" };
  }

  const dateRange = parseDateRange(startDate, endDate);
  if (dateRange) {
    where.returnDate = dateRange;
  }

  if (includeWarehouseReturns === false || includeWarehouseReturns === "false" || includeWarehouseReturns === "0") {
    where.isWarehouseReturn = false;
  }

  if (returnType && returnType !== "All") {
    const normalized = String(returnType).trim().toUpperCase().replace(/\s+/g, "_");
    if (normalized === "RTO") {
      where.returnType = { in: ["RTO", "COURIER_RETURN"] };
    } else {
      where.returnType = normalized;
    }
  }

  if (state && state !== "All") {
    where.state = { equals: String(state).trim(), mode: "insensitive" };
  }

  if (productName && String(productName).trim()) {
    where.productName = { contains: String(productName).trim(), mode: "insensitive" };
  }

  if (category && category !== "All" && category !== "Select Category") {
    where.category = { equals: String(category).trim(), mode: "insensitive" };
  }

  const uploadDateRange = parseDateRange(uploadStartDate, uploadEndDate);
  if (uploadDateRange) {
    where.createdAt = uploadDateRange;
  }

  if (transferIn && transferIn !== "All" && transferIn !== "Select Transfer-in") {
    where.transferIn = { equals: String(transferIn).trim(), mode: "insensitive" };
  }

  if (reason && reason !== "All" && reason !== "Select Reason") {
    const rVal = String(reason).trim();
    if (rVal.toLowerCase() === "damaged return") {
      where.OR = [
        ...(where.OR || []),
        { damagedQty: { gt: 0 } },
        { reason: { contains: "damaged", mode: "insensitive" } },
      ];
    } else if (rVal.toLowerCase() === "wrong product received") {
      where.reason = { contains: "wrong", mode: "insensitive" };
    } else {
      where.reason = { equals: rVal, mode: "insensitive" };
    }
  }

  if (search && String(search).trim()) {
    const q = String(search).trim();
    where.OR = [
      { orderNo: { contains: q, mode: "insensitive" } },
      { productSku: { contains: q, mode: "insensitive" } },
      { productName: { contains: q, mode: "insensitive" } },
      { marketplaceSku: { contains: q, mode: "insensitive" } },
      { reason: { contains: q, mode: "insensitive" } },
      { fwdTrackingNo: { contains: q, mode: "insensitive" } },
      { category: { contains: q, mode: "insensitive" } },
    ];
  }

  return where;
}

async function safeFindReturns(where) {
  try {
    return await prisma.marketplaceReturn.findMany({
      where,
      orderBy: { returnDate: "desc" },
    });
  } catch (err) {
    // Gracefully handle unmigrated table in dev/staging without crashing UI
    if (err?.code === "P2021" || String(err?.message || "").includes("does not exist")) {
      return [];
    }
    throw err;
  }
}

function paginateArray(items, page = 1, limit = 10) {
  const safeLimit = Math.max(1, Number(limit) || 10);
  const total = items.length;
  const totalPages = Math.max(1, Math.ceil(total / safeLimit));
  const safePage = Math.min(Math.max(1, Number(page) || 1), totalPages);
  const start = (safePage - 1) * safeLimit;
  return {
    items: items.slice(start, start + safeLimit),
    meta: {
      total,
      page: safePage,
      limit: safeLimit,
      totalPages,
    },
  };
}

export async function getReturnSummaryReportRepo(userId, filters = {}) {
  const where = buildReturnWhere(userId, filters);
  const rows = await safeFindReturns(where);

  const grouped = new Map();
  let totalReturnQty = 0;
  let totalReturnAmount = 0;

  for (const r of rows) {
    const raw = r.rawPayload && typeof r.rawPayload === "object" ? r.rawPayload : {};
    const batchNo =
      String(raw.returnBatchNo || raw.returnSource || r.returnId || r.orderNo || r.id).trim();
    const dateKey = r.returnDate ? new Date(r.returnDate).toISOString().slice(0, 10) : "-";
    const key = `${batchNo}::${r.marketplaceName}::${r.webstoreName || "-"}::${dateKey}`;

    const existing = grouped.get(key) || {
      id: key,
      returnBatchNo: batchNo,
      ocReturnDate: r.returnDate,
      marketplaceName: r.marketplaceName,
      webstoreName: r.webstoreName || "-",
      returnQty: 0,
      returnAmount: 0,
      returnedBy: String(raw.returnedBy || "-").trim() || "-",
      details: [],
    };

    const qty = Number(r.returnQty || 0);
    const amt = Number(r.returnAmount || 0);

    existing.returnQty += qty;
    existing.returnAmount += amt;
    existing.details.push({
      id: r.id,
      orderNo: r.orderNo,
      productSku: r.productSku,
      marketplaceSku: r.marketplaceSku || "-",
      rackAddress: String(raw.rackAddress || r.webstoreName || "-").trim() || "-",
      returnQty: qty,
      returnAmount: amt,
      transferIn: r.transferIn || "Inventory",
      reason: r.reason || "-",
    });
    grouped.set(key, existing);

    totalReturnQty += qty;
    totalReturnAmount += amt;
  }

  const allItems = Array.from(grouped.values()).sort(
    (a, b) => new Date(b.ocReturnDate).getTime() - new Date(a.ocReturnDate).getTime()
  );
  const { items, meta } = paginateArray(allItems, filters.page, filters.limit);

  return {
    items,
    meta,
    totals: {
      totalReturnQty,
      totalReturnAmount,
    },
  };
}

export async function getReturnAnalysisReportRepo(userId, filters = {}) {
  const tab = String(filters.tab || "summary").toLowerCase();
  const where = buildReturnWhere(userId, filters);
  const rows = await safeFindReturns(where);

  if (tab === "summary") {
    const skuMap = new Map();
    let totalDamagedQty = 0;
    let totalUndamagedQty = 0;
    let totalQty = 0;

    for (const r of rows) {
      const skuKey = r.productSku || "UNKNOWN";
      const current = skuMap.get(skuKey) || {
        id: skuKey,
        productSku: r.productSku,
        productName: r.productName || r.productSku,
        category: r.category || "-",
        damagedQty: 0,
        undamagedQty: 0,
        quantity: 0,
      };
      const dmg = Number(r.damagedQty || 0);
      const undmg = Number(r.undamagedQty || 0);
      const qty = Number(r.returnQty || dmg + undmg || 0);

      current.damagedQty += dmg;
      current.undamagedQty += undmg;
      current.quantity += qty;
      skuMap.set(skuKey, current);

      totalDamagedQty += dmg;
      totalUndamagedQty += undmg;
      totalQty += qty;
    }

    const allItems = Array.from(skuMap.values());
    const availableReasons = Array.from(
      new Set(rows.map((r) => (r.reason || "").trim()).filter(Boolean))
    ).sort();

    const { items, meta } = paginateArray(allItems, filters.page, filters.limit);
    return {
      tab,
      items,
      reasons: availableReasons,
      meta,
      totals: {
        damagedQty: totalDamagedQty,
        undamagedQty: totalUndamagedQty,
        quantity: totalQty,
      },
    };
  }

  if (tab === "detail") {
    let totalReturnQty = 0;
    let totalReturnAmount = 0;

    const allItems = rows.map((r) => {
      const qty = Number(r.returnQty || 0);
      const amt = Number(r.returnAmount || 0);
      totalReturnQty += qty;
      totalReturnAmount += amt;
      return {
        id: r.id,
        marketplaceName: r.marketplaceName,
        webstoreName: r.webstoreName || "-",
        orderNo: r.orderNo,
        orderDate: r.orderDate,
        fwdCourierPartner: r.fwdCourierPartner || "-",
        fwdTrackingNo: r.fwdTrackingNo || "-",
        marketplaceSku: r.marketplaceSku || "-",
        productSku: r.productSku,
        returnDate: r.returnDate,
        transferIn: r.transferIn || "Inventory",
        reason: r.reason || "-",
        returnQty: qty,
        returnAmount: amt,
        claimStatus: r.claimStatus || null,
      };
    });

    const availableReasons = Array.from(
      new Set(rows.map((r) => (r.reason || "").trim()).filter(Boolean))
    ).sort();

    const { items, meta } = paginateArray(allItems, filters.page, filters.limit);
    return {
      tab,
      items,
      reasons: availableReasons,
      meta,
      totals: {
        returnQty: totalReturnQty,
        returnAmount: totalReturnAmount,
      },
    };
  }

  if (tab === "reason") {
    const reasonMap = new Map();
    let totalUnits = 0;

    for (const r of rows) {
      const reasonName = (r.reason || "Unspecified").trim();
      const qty = Number(r.returnQty || 1);
      reasonMap.set(reasonName, (reasonMap.get(reasonName) || 0) + qty);
      totalUnits += qty;
    }

    const allItems = Array.from(reasonMap.entries())
      .map(([reason, units]) => ({
        id: reason,
        reason,
        units,
        returnPercent: totalUnits > 0 ? Number(((units / totalUnits) * 100).toFixed(2)) : 0,
      }))
      .sort((a, b) => b.units - a.units);

    const highThreshold = allItems.length > 0 ? allItems[0].units * 0.5 : 0;
    const highCount = allItems.filter((item) => item.units >= highThreshold && item.units > 0).length;
    const lowCount = allItems.length - highCount;

    const availableReasons = Array.from(
      new Set(rows.map((r) => (r.reason || "").trim()).filter(Boolean))
    ).sort();

    const { items, meta } = paginateArray(allItems, filters.page, filters.limit);
    return {
      tab,
      items,
      reasons: availableReasons,
      meta,
      totals: {
        totalUnits,
        highCount,
        lowCount,
      },
    };
  }

  if (tab === "sku") {
    const skuMap = new Map();
    for (const r of rows) {
      const sku = r.productSku || "UNKNOWN";
      const existing = skuMap.get(sku) || {
        label: sku,
        productName: r.productName || sku,
        value: 0,
      };
      existing.value += Number(r.returnQty || 1);
      skuMap.set(sku, existing);
    }

    const limitOpt = String(filters.limitOption || "Highest 20 SKU");
    const isAll = limitOpt.trim().toLowerCase() === "all";
    const countMatch = limitOpt.match(/(\d+)/);
    const topN = isAll ? skuMap.size : countMatch ? Number(countMatch[1]) : 20;
    const isLowest = limitOpt.toLowerCase().includes("lowest");

    const sorted = Array.from(skuMap.values()).sort((a, b) =>
      isLowest ? a.value - b.value : b.value - a.value
    );

    return {
      tab,
      chartData: isAll ? sorted : sorted.slice(0, topN),
      meta: { total: sorted.length, page: 1, limit: topN || 20, totalPages: 1 },
    };
  }

  if (tab === "month") {
    const monthMap = new Map();
    let totalReturnQty = 0;
    for (const r of rows) {
      const d = new Date(r.returnDate);
      if (Number.isNaN(d.getTime())) continue;
      const key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
      const label = `${MONTH_FULL_NAMES[d.getUTCMonth()]}-${d.getUTCFullYear()}`;
      const raw = r.rawPayload && typeof r.rawPayload === "object" ? r.rawPayload : {};
      const qty = Number(r.returnQty || 1);
      const sales = Number(raw.salesQty || 0);
      const existing = monthMap.get(key) || {
        key,
        label,
        returnQty: 0,
        salesQty: 0,
        value: 0,
      };
      existing.returnQty += qty;
      existing.salesQty += sales;
      totalReturnQty += qty;
      monthMap.set(key, existing);
    }

    const chartData = Array.from(monthMap.values())
      .sort((a, b) => a.key.localeCompare(b.key))
      .map((m) => {
        const returnPercent =
          m.salesQty > 0
            ? Number(((m.returnQty / m.salesQty) * 100).toFixed(2))
            : totalReturnQty > 0
            ? Number(((m.returnQty / totalReturnQty) * 100).toFixed(2))
            : 0;
        return {
          key: m.key,
          label: m.label,
          salesQty: m.salesQty,
          returnQty: m.returnQty,
          value: returnPercent,
          productName: `${m.label} (Return: ${m.returnQty}, Sales: ${m.salesQty})`,
        };
      });

    return {
      tab,
      chartData,
      meta: { total: chartData.length, page: 1, limit: 10, totalPages: 1 },
    };
  }

  // tab === "state"
  const stateMap = new Map();
  const availableStates = new Set();
  let totalStateReturnQty = 0;
  for (const r of rows) {
    const st = (r.state || "Unknown").trim();
    availableStates.add(st);
    const raw = r.rawPayload && typeof r.rawPayload === "object" ? r.rawPayload : {};
    const qty = Number(r.returnQty || 1);
    const sales = Number(raw.salesQty || 0);
    const existing = stateMap.get(st) || {
      label: st,
      returnQty: 0,
      salesQty: 0,
    };
    existing.returnQty += qty;
    existing.salesQty += sales;
    totalStateReturnQty += qty;
    stateMap.set(st, existing);
  }

  const chartData = Array.from(stateMap.values())
    .map((s) => {
      const returnPercent =
        s.salesQty > 0
          ? Number(((s.returnQty / s.salesQty) * 100).toFixed(2))
          : totalStateReturnQty > 0
          ? Number(((s.returnQty / totalStateReturnQty) * 100).toFixed(2))
          : 0;
      return {
        label: s.label,
        salesQty: s.salesQty,
        returnQty: s.returnQty,
        returnPercent,
        value: Math.round(returnPercent),
        productName: `${s.label} (${returnPercent}% | Return: ${s.returnQty}, Sales: ${s.salesQty})`,
      };
    })
    .sort((a, b) => b.returnPercent - a.returnPercent);

  return {
    tab: "state",
    chartData,
    states: Array.from(availableStates).sort(),
    meta: { total: chartData.length, page: 1, limit: 10, totalPages: 1 },
  };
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

function formatOrderDateTime(val) {
  if (!val) return "";
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return "";
  const dd = String(d.getUTCDate()).padStart(2, "0");
  const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
  const yyyy = d.getUTCFullYear();
  const hh = String(d.getUTCHours()).padStart(2, "0");
  const min = String(d.getUTCMinutes()).padStart(2, "0");
  const ss = String(d.getUTCSeconds()).padStart(2, "0");
  return `${dd}/${mm}/${yyyy} ${hh}:${min}:${ss}`;
}

export async function exportReturnAnalysisExcelRepo(userId, filters = {}) {
  const where = buildReturnWhere(userId, filters);
  const rows = await safeFindReturns(where);

  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Return Analysis");

  ws.columns = [
    { header: "Sr.No", key: "srNo", width: 10 },
    { header: "Webstore Name", key: "webstoreName", width: 36 },
    { header: "Sales Return Code", key: "salesReturnCode", width: 18 },
    { header: "Order No", key: "orderNo", width: 18 },
    { header: "Order Date", key: "orderDate", width: 20 },
    { header: "Marketplace Sub SKU", key: "marketplaceSubSku", width: 22 },
    { header: "Product SKU", key: "productSku", width: 38 },
    { header: "Return Date", key: "returnDate", width: 15 },
    { header: "Return Qty", key: "returnQty", width: 12 },
    { header: "Return Amount", key: "returnAmount", width: 15 },
    { header: "Transfer In", key: "transferIn", width: 14 },
    { header: "Return Reason", key: "returnReason", width: 24 },
    { header: "Return Upload Date", key: "returnUploadDate", width: 18 },
    { header: "Return Source", key: "returnSource", width: 36 },
    { header: "Returned By", key: "returnedBy", width: 18 },
    { header: "Marketplace RefNo", key: "marketplaceRefNo", width: 20 },
    { header: "TicketID", key: "ticketId", width: 18 },
    { header: "CaseID", key: "caseId", width: 18 },
    { header: "ClaimOpenDate", key: "claimOpenDate", width: 16 },
    { header: "Subject", key: "subject", width: 24 },
    { header: "Remarks", key: "remarks", width: 30 },
  ];

  let totalReturnQty = 0;
  let totalReturnAmount = 0;

  rows.forEach((r, idx) => {
    const raw = r.rawPayload && typeof r.rawPayload === "object" ? r.rawPayload : {};
    const webstoreLabel =
      r.marketplaceName && r.webstoreName && !r.webstoreName.startsWith(r.marketplaceName)
        ? `${r.marketplaceName}-${r.webstoreName}`
        : r.webstoreName || r.marketplaceName || "";

    const qty = Number(r.returnQty || 0);
    const amt = Number(r.returnAmount || 0);
    totalReturnQty += qty;
    totalReturnAmount += amt;

    ws.addRow({
      srNo: idx + 1,
      webstoreName: webstoreLabel,
      salesReturnCode: r.returnId || raw.salesReturnCode || "",
      orderNo: r.orderNo || "",
      orderDate: formatOrderDateTime(r.orderDate),
      marketplaceSubSku: r.marketplaceSku || "",
      productSku: r.productSku || "",
      returnDate: formatDdMmYyyy(r.returnDate),
      returnQty: qty,
      returnAmount: amt,
      transferIn: r.transferIn || "Inventory",
      returnReason: r.reason || "",
      returnUploadDate: formatDdMmYyyy(r.createdAt),
      returnSource: raw.returnSource || "",
      returnedBy: raw.returnedBy || "",
      marketplaceRefNo: r.channelOrderId || raw.marketplaceRefNo || "",
      ticketId: raw.ticketId || "",
      caseId: raw.caseId || "",
      claimOpenDate: formatDdMmYyyy(r.claimUpdatedAt),
      subject: r.claimStatus || raw.subject || "",
      remarks: r.claimRemarks || "",
    });
  });

  const totalRow = ws.addRow({
    productSku: "Total",
    returnQty: totalReturnQty,
    returnAmount: Number(totalReturnAmount.toFixed(2)),
  });
  totalRow.font = { bold: true };

  const headerRow = ws.getRow(1);
  headerRow.font = { bold: true, color: { argb: "FFFFFFFF" } };
  headerRow.fill = {
    type: "pattern",
    pattern: "solid",
    fgColor: { argb: "FF4472C4" },
  };

  return wb.xlsx.writeBuffer();
}

export async function exportReturnSummaryExcelRepo(userId, filters = {}) {
  const wb = new ExcelJS.Workbook();
  const activeTab = String(filters.tab || "").toLowerCase();
  const isDetail = activeTab === "detail";
  const isReason = activeTab === "reason";
  const isSku = activeTab === "sku";
  const isMonth = activeTab === "month";
  const isState = activeTab === "state";

  if (isState) {
    const result = await getReturnAnalysisReportRepo(userId, {
      ...filters,
      tab: "state",
    });
    const chartItems = result.chartData || [];
    const ws = wb.addWorksheet("State Wise Summary");
    ws.columns = [
      { header: "Sr.No", key: "srNo", width: 10 },
      { header: "State", key: "state", width: 32 },
      { header: "Sales Qty", key: "salesQty", width: 14 },
      { header: "Return Qty", key: "returnQty", width: 14 },
      { header: "Return %", key: "returnPer", width: 14 },
    ];

    let totalSalesQty = 0;
    let totalReturnQty = 0;

    chartItems.forEach((item, idx) => {
      const sales = Number(item.salesQty || 0);
      const ret = Number(item.returnQty || 0);
      totalSalesQty += sales;
      totalReturnQty += ret;
      ws.addRow({
        srNo: idx + 1,
        state: item.label || "",
        salesQty: sales,
        returnQty: ret,
        returnPer: Number(item.returnPercent ?? item.value ?? 0),
      });
    });

    const totalReturnPer =
      totalSalesQty > 0 ? Number(((totalReturnQty / totalSalesQty) * 100).toFixed(2)) : 0;
    const totalRow = ws.addRow({
      state: "Total",
      salesQty: totalSalesQty,
      returnQty: totalReturnQty,
      returnPer: totalReturnPer,
    });
    totalRow.font = { bold: true };

    const headerRow = ws.getRow(1);
    headerRow.font = { bold: true, color: { argb: "FFFFFFFF" } };
    headerRow.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FF4472C4" },
    };

    return wb.xlsx.writeBuffer();
  }

  if (isMonth) {
    const result = await getReturnAnalysisReportRepo(userId, {
      ...filters,
      tab: "month",
    });
    const chartItems = result.chartData || [];
    const ws = wb.addWorksheet("Month Wise Summary");
    ws.columns = [
      { header: "Sr.No", key: "srNo", width: 10 },
      { header: "Month", key: "month", width: 22 },
      { header: "Sales Qty", key: "salesQty", width: 14 },
      { header: "Return Qty", key: "returnQty", width: 14 },
      { header: "Return %", key: "returnPer", width: 14 },
    ];

    let totalSalesQty = 0;
    let totalReturnQty = 0;

    chartItems.forEach((item, idx) => {
      const sales = Number(item.salesQty || 0);
      const ret = Number(item.returnQty || 0);
      totalSalesQty += sales;
      totalReturnQty += ret;
      ws.addRow({
        srNo: idx + 1,
        month: item.label || "",
        salesQty: sales,
        returnQty: ret,
        returnPer: Number(item.value || 0),
      });
    });

    const totalReturnPer =
      totalSalesQty > 0 ? Number(((totalReturnQty / totalSalesQty) * 100).toFixed(2)) : 0;
    const totalRow = ws.addRow({
      month: "Total",
      salesQty: totalSalesQty,
      returnQty: totalReturnQty,
      returnPer: totalReturnPer,
    });
    totalRow.font = { bold: true };

    const headerRow = ws.getRow(1);
    headerRow.font = { bold: true, color: { argb: "FFFFFFFF" } };
    headerRow.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FF4472C4" },
    };

    return wb.xlsx.writeBuffer();
  }

  if (isSku) {
    const result = await getReturnAnalysisReportRepo(userId, {
      ...filters,
      tab: "sku",
    });
    const chartItems = result.chartData || [];
    const totalReturnQty = chartItems.reduce((sum, item) => sum + Number(item.value || 0), 0);

    const ws = wb.addWorksheet("SKU Wise Summary");
    ws.columns = [
      { header: "Sr.No", key: "srNo", width: 10 },
      { header: "Product SKU", key: "productSku", width: 34 },
      { header: "Sales Qty", key: "salesQty", width: 14 },
      { header: "Return Qty", key: "returnQty", width: 14 },
      { header: "Return Per", key: "returnPer", width: 14 },
    ];

    let totalSalesQty = 0;

    chartItems.forEach((item, idx) => {
      const returnQty = Number(item.value || 0);
      const salesQty = Number(item.salesQty || 0);
      totalSalesQty += salesQty;
      const returnPer =
        salesQty > 0
          ? Number(((returnQty / salesQty) * 100).toFixed(2))
          : totalReturnQty > 0
          ? Number(((returnQty / totalReturnQty) * 100).toFixed(2))
          : 0;

      ws.addRow({
        srNo: idx + 1,
        productSku: item.label || "",
        salesQty,
        returnQty,
        returnPer,
      });
    });

    const totalReturnPer =
      totalSalesQty > 0
        ? Number(((totalReturnQty / totalSalesQty) * 100).toFixed(2))
        : totalReturnQty > 0
        ? 100
        : 0;
    const totalRow = ws.addRow({
      productSku: "Total",
      salesQty: totalSalesQty,
      returnQty: totalReturnQty,
      returnPer: totalReturnPer,
    });
    totalRow.font = { bold: true };

    const headerRow = ws.getRow(1);
    headerRow.font = { bold: true, color: { argb: "FFFFFFFF" } };
    headerRow.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FF4472C4" },
    };

    return wb.xlsx.writeBuffer();
  }

  if (isReason) {
    const result = await getReturnAnalysisReportRepo(userId, {
      ...filters,
      tab: "reason",
      page: 1,
      limit: 100000,
    });
    const ws = wb.addWorksheet("Reason Wise Summary");
    ws.columns = [
      { header: "Sr.No", key: "srNo", width: 10 },
      { header: "Reason", key: "reason", width: 38 },
      { header: "Return Qty", key: "units", width: 16 },
      { header: "Return Per", key: "returnPercent", width: 16 },
    ];

    let totalUnits = 0;
    let totalPercent = 0;

    (result.items || []).forEach((item, idx) => {
      const u = Number(item.units || 0);
      const p = Number(item.returnPercent || 0);
      totalUnits += u;
      totalPercent += p;
      ws.addRow({
        srNo: idx + 1,
        reason: item.reason || "",
        units: u,
        returnPercent: p,
      });
    });

    const totalRow = ws.addRow({
      reason: "Total",
      units: totalUnits,
      returnPercent: Number(totalPercent.toFixed(2)),
    });
    totalRow.font = { bold: true };

    const headerRow = ws.getRow(1);
    headerRow.font = { bold: true, color: { argb: "FFFFFFFF" } };
    headerRow.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FF4472C4" },
    };

    return wb.xlsx.writeBuffer();
  }

  if (isDetail) {
    const where = buildReturnWhere(userId, filters);
    const rows = await safeFindReturns(where);
    const ws = wb.addWorksheet("Return Detail Summary");

    ws.columns = [
      { header: "Sr.No", key: "srNo", width: 10 },
      { header: "Webstore Name", key: "webstoreName", width: 36 },
      { header: "Order No", key: "orderNo", width: 18 },
      { header: "Order Date", key: "orderDate", width: 20 },
      { header: "Marketplace Sub SKU", key: "marketplaceSubSku", width: 22 },
      { header: "Product SKU", key: "productSku", width: 38 },
      { header: "HSN Code", key: "hsnCode", width: 14 },
      { header: "Return Date", key: "returnDate", width: 15 },
      { header: "Return Qty", key: "returnQty", width: 12 },
      { header: "Return Amount", key: "returnAmount", width: 15 },
      { header: "Transfer In", key: "transferIn", width: 14 },
      { header: "Return Reason", key: "returnReason", width: 24 },
      { header: "Return Upload Date", key: "returnUploadDate", width: 18 },
      { header: "Return Source", key: "returnSource", width: 36 },
      { header: "Returned By", key: "returnedBy", width: 18 },
      { header: "Marketplace RefNo", key: "marketplaceRefNo", width: 20 },
      { header: "Fwd.Couriour Partner", key: "fwdCourierPartner", width: 22 },
      { header: "Fwd.Tracking No", key: "fwdTrackingNo", width: 20 },
    ];

    let totalDetailQty = 0;
    let totalDetailAmt = 0;

    rows.forEach((r, idx) => {
      const raw = r.rawPayload && typeof r.rawPayload === "object" ? r.rawPayload : {};
      const webstoreLabel =
        r.marketplaceName && r.webstoreName && !r.webstoreName.startsWith(r.marketplaceName)
          ? `${r.marketplaceName}-${r.webstoreName}`
          : r.webstoreName || r.marketplaceName || "";

      const qty = Number(r.returnQty || 0);
      const amt = Number(r.returnAmount || 0);
      totalDetailQty += qty;
      totalDetailAmt += amt;

      ws.addRow({
        srNo: idx + 1,
        webstoreName: webstoreLabel,
        orderNo: r.orderNo || "",
        orderDate: formatOrderDateTime(r.orderDate),
        marketplaceSubSku: r.marketplaceSku || "",
        productSku: r.productSku || "",
        hsnCode: raw.hsnCode || "",
        returnDate: formatDdMmYyyy(r.returnDate),
        returnQty: qty,
        returnAmount: amt,
        transferIn: r.transferIn || "Inventory",
        returnReason: r.reason || "",
        returnUploadDate: formatDdMmYyyy(r.createdAt),
        returnSource: raw.returnSource || "",
        returnedBy: raw.returnedBy || "",
        marketplaceRefNo: r.channelOrderId || raw.marketplaceRefNo || "",
        fwdCourierPartner: r.fwdCourierPartner || "-",
        fwdTrackingNo: r.fwdTrackingNo || "",
      });
    });

    const totalRow = ws.addRow({
      productSku: "Total",
      returnQty: totalDetailQty,
      returnAmount: Number(totalDetailAmt.toFixed(2)),
    });
    totalRow.font = { bold: true };

    const headerRow = ws.getRow(1);
    headerRow.font = { bold: true, color: { argb: "FFFFFFFF" } };
    headerRow.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FF4472C4" },
    };

    return wb.xlsx.writeBuffer();
  }

  const result = await getReturnAnalysisReportRepo(userId, {
    ...filters,
    tab: "summary",
    page: 1,
    limit: 100000,
  });

  const ws = wb.addWorksheet("Return Summary");

  ws.columns = [
    { header: "Sr.No", key: "srNo", width: 10 },
    { header: "Product SKU", key: "productSku", width: 32 },
    { header: "Product Name", key: "productName", width: 36 },
    { header: "Category", key: "category", width: 20 },
    { header: "Damaged Return Qty", key: "damagedQty", width: 22 },
    { header: "Undamaged Return Qty", key: "undamagedQty", width: 24 },
    { header: "Total Return Qty", key: "quantity", width: 20 },
  ];

  let totalDamaged = 0;
  let totalUndamaged = 0;
  let totalQty = 0;

  (result.items || []).forEach((item, idx) => {
    const dmg = Number(item.damagedQty || 0);
    const undmg = Number(item.undamagedQty || 0);
    const qty = Number(item.quantity || 0);
    totalDamaged += dmg;
    totalUndamaged += undmg;
    totalQty += qty;
    ws.addRow({
      srNo: idx + 1,
      productSku: item.productSku || "",
      productName: item.productName || "",
      category: item.category || "",
      damagedQty: dmg,
      undamagedQty: undmg,
      quantity: qty,
    });
  });

  const totalRow = ws.addRow({
    productSku: "Total",
    damagedQty: totalDamaged,
    undamagedQty: totalUndamaged,
    quantity: totalQty,
  });
  totalRow.font = { bold: true };

  const headerRow = ws.getRow(1);
  headerRow.font = { bold: true, color: { argb: "FFFFFFFF" } };
  headerRow.fill = {
    type: "pattern",
    pattern: "solid",
    fgColor: { argb: "FF4472C4" },
  };

  return wb.xlsx.writeBuffer();
}

export async function generateReturnClaimTemplateRepo() {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Return Claim Template");
  ws.columns = [
    { header: "Order No", key: "orderNo", width: 20 },
    { header: "Product SKU", key: "productSku", width: 28 },
    { header: "Return ID", key: "returnId", width: 20 },
    { header: "Claim Status", key: "claimStatus", width: 18 },
    { header: "Claim Remarks", key: "claimRemarks", width: 36 },
  ];
  ws.getRow(1).font = { bold: true };
  return wb.xlsx.writeBuffer();
}

function parseExcelDateValue(val) {
  if (!val) return null;
  if (val instanceof Date && !Number.isNaN(val.getTime())) return val;
  if (typeof val === "number") {
    // Excel serial date
    const utcDays = Math.floor(val - 25569);
    const d = new Date(utcDays * 86400 * 1000);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  const str = String(val).trim();
  if (!str) return null;
  // DD/MM/YYYY HH:mm:ss or DD-MM-YYYY
  const dmy = str.match(/^(\d{2})[\/\-](\d{2})[\/\-](\d{4})(?:\s+(\d{2}):(\d{2}):(\d{2}))?$/);
  if (dmy) {
    const [, dd, mm, yyyy, hh = "00", min = "00", ss = "00"] = dmy;
    const d = new Date(`${yyyy}-${mm}-${dd}T${hh}:${min}:${ss}.000Z`);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  const parsed = new Date(str);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export async function uploadReturnClaimTemplateRepo(userId, fileBuffer) {
  if (!fileBuffer) {
    throw new Error("No file uploaded.");
  }
  const workbook = XLSX.read(fileBuffer, { type: "buffer", cellDates: false });
  const sheetName = workbook.SheetNames[0];
  if (!sheetName) {
    throw new Error("Uploaded workbook has no sheets.");
  }
  const rows = XLSX.utils.sheet_to_json(workbook.Sheets[sheetName]);
  if (rows.length === 0) {
    return { totalRows: 0, updatedCount: 0 };
  }

  // 1. Parse all rows in memory first
  const parsedMap = new Map();
  const orderNosSet = new Set();

  for (const row of rows) {
    const orderNo = String(row["Order No"] || row.orderNo || "").trim();
    const productSku = String(row["Product SKU"] || row.productSku || "").trim();
    if (!orderNo || !productSku) continue;

    const webstoreRaw = String(row["Webstore Name"] || row.webstoreName || "").trim();
    const dashIdx = webstoreRaw.indexOf("-");
    const marketplaceName =
      String(row["Marketplace Name"] || row.marketplaceName || "").trim() ||
      (dashIdx > 0 ? webstoreRaw.slice(0, dashIdx).trim() : "Marketplace");
    const webstoreName =
      dashIdx > 0 ? webstoreRaw.slice(dashIdx + 1).trim() : webstoreRaw || null;

    const returnId = String(row["Sales Return Code"] || row["Return ID"] || row.returnId || "").trim() || null;
    const orderDate = parseExcelDateValue(row["Order Date"] || row.orderDate);
    const marketplaceSku = String(row["Marketplace Sub SKU"] || row["Marketplace SKU"] || row.marketplaceSku || "").trim() || null;
    const hsnCode = String(row["HSN Code"] || row.hsnCode || "").trim();
    const returnDate = parseExcelDateValue(row["Return Date"] || row.returnDate) || new Date();
    const returnQty = Math.max(0, Number(row["Return Qty"] ?? row.returnQty ?? 1) || 1);
    const returnAmount = Number(row["Return Amount"] ?? row.returnAmount ?? 0) || 0;
    const transferIn = String(row["Transfer In"] || row.transferIn || "Inventory").trim();
    const reason = String(row["Return Reason"] || row["Reason"] || row.reason || "").trim() || null;
    const returnSource = String(row["Return Source"] || row.returnSource || "").trim();
    const returnedBy = String(row["Returned By"] || row.returnedBy || "").trim();
    const channelOrderId = String(row["Marketplace RefNo"] || row.channelOrderId || "").trim() || null;
    const fwdCourierPartner = String(
      row["Fwd.Couriour Partner"] || row["Fwd.Courier Partner"] || row.fwdCourierPartner || ""
    ).trim() || null;
    const fwdTrackingNo = String(row["Fwd.Tracking No"] || row.fwdTrackingNo || "").trim() || null;

    const ticketId = String(row["TicketID"] || row.ticketId || "").trim();
    const caseId = String(row["CaseID"] || row.caseId || "").trim();
    const claimOpenDate = parseExcelDateValue(row["ClaimOpenDate"] || row.claimOpenDate);
    const claimStatus = String(
      row["Subject"] || row["Claim Status"] || row.claimStatus || (ticketId || caseId ? "OPENED" : "")
    ).trim() || null;
    const claimRemarks = String(row["Remarks"] || row["Claim Remarks"] || row.claimRemarks || "").trim() || null;

    const isScrap = transferIn.toLowerCase().includes("scrap");
    const damagedQty = isScrap ? returnQty : 0;
    const undamagedQty = isScrap ? 0 : returnQty;

    const rawPayload = {
      ...(hsnCode ? { hsnCode } : {}),
      ...(returnSource ? { returnSource } : {}),
      ...(returnedBy ? { returnedBy } : {}),
      ...(ticketId ? { ticketId } : {}),
      ...(caseId ? { caseId } : {}),
      ...(returnId ? { salesReturnCode: returnId } : {}),
    };

    orderNosSet.add(orderNo);
    parsedMap.set(`${orderNo}::${productSku}`, {
      userId,
      marketplaceName,
      webstoreName,
      orderNo,
      orderDate,
      channelOrderId,
      returnId,
      returnDate,
      marketplaceSku,
      productSku,
      productName: productSku,
      transferIn,
      reason,
      damagedQty,
      undamagedQty,
      returnQty,
      returnAmount,
      fwdCourierPartner,
      fwdTrackingNo,
      claimStatus,
      claimRemarks,
      claimUpdatedAt: claimOpenDate || (claimStatus || claimRemarks ? new Date() : null),
      rawPayload,
    });
  }

  if (parsedMap.size === 0) {
    return { totalRows: rows.length, updatedCount: 0 };
  }

  let updatedCount = 0;

  try {
    // 2. Fetch all existing records in a single query
    const orderNos = Array.from(orderNosSet);
    const existingRows = await prisma.marketplaceReturn.findMany({
      where: {
        userId,
        orderNo: { in: orderNos },
      },
      select: { id: true, orderNo: true, productSku: true, rawPayload: true },
    });

    const existingMap = new Map();
    for (const ex of existingRows) {
      existingMap.set(`${ex.orderNo}::${ex.productSku}`, ex);
    }

    const toCreate = [];
    const toUpdate = [];

    for (const [key, item] of parsedMap.entries()) {
      const existing = existingMap.get(key);
      if (existing) {
        const mergedRaw = {
          ...(existing.rawPayload && typeof existing.rawPayload === "object" ? existing.rawPayload : {}),
          ...item.rawPayload,
        };
        toUpdate.push({
          id: existing.id,
          data: {
            marketplaceName: item.marketplaceName,
            webstoreName: item.webstoreName,
            returnId: item.returnId,
            orderDate: item.orderDate,
            marketplaceSku: item.marketplaceSku,
            returnDate: item.returnDate,
            returnQty: item.returnQty,
            returnAmount: item.returnAmount,
            transferIn: item.transferIn,
            reason: item.reason,
            damagedQty: item.damagedQty,
            undamagedQty: item.undamagedQty,
            channelOrderId: item.channelOrderId,
            fwdCourierPartner: item.fwdCourierPartner,
            fwdTrackingNo: item.fwdTrackingNo,
            claimStatus: item.claimStatus,
            claimRemarks: item.claimRemarks,
            claimUpdatedAt: item.claimUpdatedAt || new Date(),
            rawPayload: mergedRaw,
          },
        });
      } else {
        toCreate.push(item);
      }
    }

    // 3. Bulk insert new records in batches
    if (toCreate.length > 0) {
      const CHUNK_SIZE = 1000;
      for (let i = 0; i < toCreate.length; i += CHUNK_SIZE) {
        const chunk = toCreate.slice(i, i + CHUNK_SIZE);
        const res = await prisma.marketplaceReturn.createMany({ data: chunk });
        updatedCount += res.count;
      }
    }

    // 4. Batch updates in parallel chunks inside a transaction
    if (toUpdate.length > 0) {
      const UPDATE_BATCH = 50;
      for (let i = 0; i < toUpdate.length; i += UPDATE_BATCH) {
        const batch = toUpdate.slice(i, i + UPDATE_BATCH);
        await prisma.$transaction(
          batch.map((u) =>
            prisma.marketplaceReturn.update({
              where: { id: u.id },
              data: u.data,
            })
          )
        );
        updatedCount += batch.length;
      }
    }
  } catch (err) {
    if (err?.code === "P2021" || String(err?.message || "").includes("does not exist")) {
      return { totalRows: rows.length, updatedCount: 0 };
    }
    throw err;
  }

  return { totalRows: rows.length, updatedCount };
}
