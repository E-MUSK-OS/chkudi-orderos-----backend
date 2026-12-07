import prisma from "../config/prisma.js";

function parseDateOrFallback(val, fallback = null) {
  if (!val) return fallback;
  if (val instanceof Date && !isNaN(val.getTime())) return val;
  if (typeof val === "string") {
    const trimmed = val.trim();
    if (!trimmed) return fallback;
    if (/^\d{2}-\d{2}-\d{4}$/.test(trimmed)) {
      const [d, m, y] = trimmed.split("-").map(Number);
      const parsed = new Date(Date.UTC(y, m - 1, d));
      if (!isNaN(parsed.getTime())) return parsed;
    }
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
      const [y, m, d] = trimmed.split("-").map(Number);
      const parsed = new Date(Date.UTC(y, m - 1, d));
      if (!isNaN(parsed.getTime())) return parsed;
    }
    const standard = new Date(trimmed);
    if (!isNaN(standard.getTime())) return standard;
  }
  return fallback;
}

function getFinancialYearLabel(date = new Date()) {
  const month = date.getMonth();
  const year = date.getFullYear();
  const startYear = month >= 3 ? year : year - 1;
  return `${startYear}-${startYear + 1}`;
}

function formatTakaBarcode(takaNo, dateVal) {
  const d = dateVal ? new Date(dateVal) : new Date();
  const valid = !isNaN(d.getTime()) ? d : new Date();
  const startYear = valid.getMonth() >= 3 ? valid.getFullYear() : valid.getFullYear() - 1;
  const fyShort = `${String(startYear).slice(-2)}${String(startYear + 1).slice(-2)}`;
  const clean = String(takaNo || "").trim().replace(/[^a-zA-Z0-9]/g, "");
  return `${clean.padStart(7, "0")}FY${fyShort}`;
}

export const getNextQcNoRepo = async (userId) => {
  const fy = getFinancialYearLabel(new Date());
  const prefix = `QC/${fy}/`;

  const existing = await prisma.qualityCheck.findMany({
    where: { userId, qcNo: { startsWith: prefix } },
    select: { qcNo: true },
  });

  let maxSeq = 0;
  for (const row of existing) {
    if (!row.qcNo) continue;
    const match = row.qcNo.trim().match(/(\d+)$/);
    if (match) {
      const num = parseInt(match[1], 10);
      if (!isNaN(num) && num > maxSeq) maxSeq = num;
    }
  }

  return `${prefix}${maxSeq + 1}`;
};

function normalizeCategory(cat) {
  const lower = String(cat || "").trim().toLowerCase();
  if (lower.includes("fabric") || lower.includes("cloth")) return "Fabric";
  if (lower.includes("trim") || lower.includes("button") || lower.includes("elastic") || lower.includes("zip") || lower.includes("label")) {
    return "Trim";
  }
  if (!lower) return "Fabric";
  return "Other";
}

export const findPendingQcsRepo = async (userId, query = {}) => {
  const {
    category = "All",
    takaNo = "",
    refNo = "",
    isIssued = "All",
    source = "",
    materialSku = "",
    startDate = "",
    endDate = "",
    search = "",
    page = 1,
    limit = 10,
  } = query;

  const [challans, mrns, completedQcs, materials, variants, minItems] =
    await Promise.all([
      prisma.materialPurchaseChallan.findMany({
        where: { userId },
        include: {
          items: true,
          supplier: { select: { partyName: true } },
        },
        orderBy: { challanDate: "desc" },
      }),
      prisma.materialReturnNote.findMany({
        where: { userId },
        include: {
          items: true,
          party: { select: { partyName: true } },
        },
        orderBy: { returnDate: "desc" },
      }),
      prisma.qualityCheck.findMany({
        where: { userId, status: "COMPLETED" },
        select: { takaNo: true, refNo: true, source: true },
      }),
      prisma.material.findMany({
        where: { userId },
        select: { id: true, masterSku: true, category: true, unit: true },
      }),
      prisma.materialVariant.findMany({
        where: { material: { userId } },
        select: {
          variantSku: true,
          material: { select: { id: true, category: true, unit: true } },
        },
      }),
      prisma.materialIssueNoteItem.findMany({
        where: { min: { userId } },
        select: { takaDetails: true },
      }),
    ]);

  const catBySku = new Map();
  for (const m of materials) {
    if (m.masterSku) catBySku.set(m.masterSku.toLowerCase(), normalizeCategory(m.category));
  }
  for (const v of variants) {
    if (v.variantSku) {
      catBySku.set(v.variantSku.toLowerCase(), normalizeCategory(v.material?.category));
    }
  }

  const issuedTakaSet = new Set();
  for (const mi of minItems) {
    const td = Array.isArray(mi.takaDetails) ? mi.takaDetails : [];
    for (const t of td) {
      if (t?.takaNo) issuedTakaSet.add(String(t.takaNo).trim().toLowerCase());
    }
  }

  const completedKeySet = new Set(
    completedQcs.map(
      (q) =>
        `${String(q.refNo || "").trim().toLowerCase()}::${String(q.takaNo || "")
          .trim()
          .toLowerCase()}`
    )
  );

  const pending = [];

  for (const ch of challans) {
    const ref = ch.challanNo || "";
    const partyName = ch.supplier?.partyName || ch.supplierName || ch.partyName || "-";
    for (const it of ch.items || []) {
      const sku = it.sku || it.materialName || "";
      const takas = Array.isArray(it.takaDetails) ? it.takaDetails : [];
      if (takas.length > 0) {
        for (const t of takas) {
          const tNo = String(t.takaNo || "").trim();
          if (!tNo) continue;
          const key = `${ref.trim().toLowerCase()}::${tNo.toLowerCase()}`;
          if (completedKeySet.has(key)) continue;
          pending.push({
            id: `Purchase:${ch.id}:${it.id}:${tNo}`,
            takaNo: tNo,
            barcode: t.barcode || formatTakaBarcode(tNo, ch.challanDate),
            materialId: it.materialId || null,
            sku,
            color: t.color || "",
            category: catBySku.get(sku.toLowerCase()) || "Fabric",
            unit: (it.unit || "MTR").toUpperCase(),
            qty: Number(t.qty) || 0,
            rate: Number(it.rate) || 0,
            width: Number(t.width) || 0,
            gsm: Number(t.gsm) || 0,
            source: "Purchase",
            sourceId: ch.id,
            partyName,
            refNo: ref,
            refDate: ch.challanDate,
            isIssued: issuedTakaSet.has(tNo.toLowerCase()),
          });
        }
      } else if (Number(it.quantity) > 0) {
        const tNo = String(it.itemNo || it.id).slice(-6);
        const key = `${ref.trim().toLowerCase()}::${tNo.toLowerCase()}`;
        if (!completedKeySet.has(key)) {
          pending.push({
            id: `Purchase:${ch.id}:${it.id}:${tNo}`,
            takaNo: tNo,
            barcode: formatTakaBarcode(tNo, ch.challanDate),
            materialId: it.materialId || null,
            sku,
            color: "",
            category: catBySku.get(sku.toLowerCase()) || "Fabric",
            unit: (it.unit || "PCS").toUpperCase(),
            qty: Number(it.quantity) || 0,
            rate: Number(it.rate) || 0,
            width: 0,
            gsm: 0,
            source: "Purchase",
            sourceId: ch.id,
            partyName,
            refNo: ref,
            refDate: ch.challanDate,
            isIssued: issuedTakaSet.has(tNo.toLowerCase()),
          });
        }
      }
    }
  }

  for (const mrn of mrns) {
    const ref = mrn.mrnNo || "";
    const partyName = mrn.party?.partyName || mrn.partyName || "-";
    const srcLabel =
      mrn.department && mrn.department.toLowerCase().includes("cut")
        ? "Cutting Layer Return"
        : "MRN";
    for (const it of mrn.items || []) {
      const sku = it.sku || it.materialName || "";
      const takas = Array.isArray(it.takaDetails) ? it.takaDetails : [];
      if (takas.length > 0) {
        for (const t of takas) {
          const tNo = String(t.takaNo || "").trim();
          if (!tNo) continue;
          const key = `${ref.trim().toLowerCase()}::${tNo.toLowerCase()}`;
          if (completedKeySet.has(key)) continue;
          pending.push({
            id: `MRN:${mrn.id}:${it.id}:${tNo}`,
            takaNo: tNo,
            barcode: formatTakaBarcode(tNo, mrn.returnDate),
            materialId: it.materialId || null,
            sku,
            color: "",
            category: catBySku.get(sku.toLowerCase()) || "Fabric",
            unit: (it.unit || "KG").toUpperCase(),
            qty: Number(t.qty) || 0,
            rate: Number(it.rate) || 0,
            width: Number(t.width || it.width) || 0,
            gsm: Number(t.gsm || it.gsm) || 0,
            source: srcLabel,
            sourceId: mrn.id,
            partyName,
            refNo: ref,
            refDate: mrn.returnDate,
            isIssued: issuedTakaSet.has(tNo.toLowerCase()),
          });
        }
      } else if (Number(it.returnQty) > 0) {
        const tNo = `R-${it.itemNo || 1}`;
        const key = `${ref.trim().toLowerCase()}::${tNo.toLowerCase()}`;
        if (!completedKeySet.has(key)) {
          pending.push({
            id: `MRN:${mrn.id}:${it.id}:${tNo}`,
            takaNo: tNo,
            barcode: formatTakaBarcode(tNo, mrn.returnDate),
            materialId: it.materialId || null,
            sku,
            color: "",
            category: catBySku.get(sku.toLowerCase()) || "Fabric",
            unit: (it.unit || "KG").toUpperCase(),
            qty: Number(it.returnQty) || 0,
            rate: Number(it.rate) || 0,
            width: Number(it.width) || 0,
            gsm: Number(it.gsm) || 0,
            source: srcLabel,
            sourceId: mrn.id,
            partyName,
            refNo: ref,
            refDate: mrn.returnDate,
            isIssued: issuedTakaSet.has(tNo.toLowerCase()),
          });
        }
      }
    }
  }

  const parsedStart = parseDateOrFallback(startDate);
  const parsedEnd = parseDateOrFallback(endDate);
  const qSearch = String(search || "").trim().toLowerCase();
  const qTaka = String(takaNo || "").trim().toLowerCase();
  const qRef = String(refNo || "").trim().toLowerCase();
  const qSource = String(source || "").trim().toLowerCase();
  const qMat = String(materialSku || "").trim().toLowerCase();

  const filtered = pending.filter((row) => {
    if (category && category !== "All" && row.category !== category) return false;
    if (qTaka && !row.takaNo.toLowerCase().includes(qTaka)) return false;
    if (qRef && !row.refNo.toLowerCase().includes(qRef)) return false;
    if (qSource && row.source.toLowerCase() !== qSource) return false;
    if (qMat && row.sku.toLowerCase() !== qMat) return false;
    if (isIssued === "true" && !row.isIssued) return false;
    if (isIssued === "false" && row.isIssued) return false;
    if (parsedStart || parsedEnd) {
      const rowDate = row.refDate ? new Date(row.refDate) : null;
      if (!rowDate || isNaN(rowDate.getTime())) return false;
      if (parsedStart && rowDate < parsedStart) return false;
      if (parsedEnd) {
        const endOfDay = new Date(parsedEnd);
        endOfDay.setUTCHours(23, 59, 59, 999);
        if (rowDate > endOfDay) return false;
      }
    }
    if (qSearch) {
      const hay = [
        row.takaNo,
        row.barcode,
        row.sku,
        row.partyName,
        row.source,
        row.refNo,
      ]
        .join(" ")
        .toLowerCase();
      if (!hay.includes(qSearch)) return false;
    }
    return true;
  });

  const sources = Array.from(new Set(pending.map((r) => r.source))).sort();
  const refNos = Array.from(new Set(pending.map((r) => r.refNo).filter(Boolean))).sort();
  const materialSkus = Array.from(
    new Set(pending.map((r) => r.sku).filter(Boolean))
  ).sort();

  const total = filtered.length;
  const pageNum = Math.max(1, parseInt(page, 10) || 1);
  const limitNum = Math.max(1, Math.min(200, parseInt(limit, 10) || 10));
  const skip = (pageNum - 1) * limitNum;

  return {
    items: filtered.slice(skip, skip + limitNum),
    total,
    page: pageNum,
    limit: limitNum,
    sources,
    refNos,
    materials: materialSkus,
  };
};

export const findCompletedQcsRepo = async (userId, query = {}) => {
  const {
    category = "All",
    qcType = "All",
    isIssued = "All",
    takaNo = "",
    refNo = "",
    startDate = "",
    endDate = "",
    search = "",
    page = 1,
    limit = 10,
  } = query;

  const where = { userId, status: "COMPLETED" };

  if (category && category !== "All") {
    where.category = category;
  }
  if (qcType && qcType !== "All") {
    where.qcType = qcType;
  }
  if (isIssued === "true") {
    where.isIssued = true;
  } else if (isIssued === "false") {
    where.isIssued = false;
  }
  if (takaNo && String(takaNo).trim()) {
    where.takaNo = { contains: String(takaNo).trim(), mode: "insensitive" };
  }
  if (refNo && String(refNo).trim()) {
    where.refNo = { contains: String(refNo).trim(), mode: "insensitive" };
  }

  const parsedStart = parseDateOrFallback(startDate);
  const parsedEnd = parseDateOrFallback(endDate);
  if (parsedStart || parsedEnd) {
    where.qcDate = {};
    if (parsedStart) where.qcDate.gte = parsedStart;
    if (parsedEnd) {
      const endOfDay = new Date(parsedEnd);
      endOfDay.setUTCHours(23, 59, 59, 999);
      where.qcDate.lte = endOfDay;
    }
  }

  if (search && String(search).trim()) {
    const q = String(search).trim();
    where.OR = [
      { qcNo: { contains: q, mode: "insensitive" } },
      { takaNo: { contains: q, mode: "insensitive" } },
      { barcode: { contains: q, mode: "insensitive" } },
      { sku: { contains: q, mode: "insensitive" } },
      { partyName: { contains: q, mode: "insensitive" } },
      { refNo: { contains: q, mode: "insensitive" } },
      { source: { contains: q, mode: "insensitive" } },
    ];
  }

  const allMatching = await prisma.qualityCheck.findMany({
    where,
    orderBy: [{ qcDate: "desc" }, { createdAt: "desc" }],
  });

  const total = allMatching.length;
  const pageNum = Math.max(1, parseInt(page, 10) || 1);
  const limitNum = Math.max(1, Math.min(200, parseInt(limit, 10) || 10));
  const skip = (pageNum - 1) * limitNum;

  return {
    items: allMatching.slice(skip, skip + limitNum),
    total,
    page: pageNum,
    limit: limitNum,
  };
};

export const findQcByIdRepo = async (id, userId) => {
  return prisma.qualityCheck.findFirst({
    where: { id, userId },
  });
};

export const createQcRepo = async (userId, data) => {
  const qcNo = data.qcNo?.trim() || (await getNextQcNoRepo(userId));
  return prisma.qualityCheck.create({
    data: {
      userId,
      qcNo,
      qcDate: parseDateOrFallback(data.qcDate, new Date()),
      status: "COMPLETED",
      source: data.source ? String(data.source).trim() : "Purchase",
      sourceId: data.sourceId || null,
      takaNo: String(data.takaNo || "").trim(),
      barcode: data.barcode ? String(data.barcode).trim() : null,
      materialId: data.materialId || null,
      sku: String(data.sku || "").trim(),
      color: data.color ? String(data.color).trim() : null,
      category: data.category ? String(data.category).trim() : "Fabric",
      unit: data.unit ? String(data.unit).trim() : "MTR",
      partyName: data.partyName ? String(data.partyName).trim() : null,
      refNo: data.refNo ? String(data.refNo).trim() : null,
      refDate: parseDateOrFallback(data.refDate, null),
      qcType: data.qcType || "Reduce",
      originalQty: Number(data.originalQty) || 0,
      originalRate: Number(data.originalRate) || 0,
      passedQty: Number(data.passedQty) || 0,
      failedQty: Number(data.failedQty) || 0,
      shortQty: Number(data.shortQty) || 0,
      rejectQty: Number(data.rejectQty) || 0,
      finalRate: Number(data.finalRate) || 0,
      width: Number(data.width) || 0,
      gsm: Number(data.gsm) || 0,
      splitDetails: Array.isArray(data.splitDetails) ? data.splitDetails : [],
      preparedBy: data.preparedBy ? String(data.preparedBy).trim() : null,
      checkedBy: data.checkedBy ? String(data.checkedBy).trim() : null,
      remarks: data.remarks ? String(data.remarks).trim() : null,
      isIssued: Boolean(data.isIssued),
    },
  });
};

export const createBatchQcRepo = async (userId, rows = []) => {
  const fy = getFinancialYearLabel(new Date());
  const prefix = `QC/${fy}/`;

  return prisma.$transaction(async (tx) => {
    const existing = await tx.qualityCheck.findMany({
      where: { userId, qcNo: { startsWith: prefix } },
      select: { qcNo: true },
    });
    let maxSeq = 0;
    for (const r of existing) {
      const m = r.qcNo?.trim().match(/(\d+)$/);
      if (m) {
        const n = parseInt(m[1], 10);
        if (!isNaN(n) && n > maxSeq) maxSeq = n;
      }
    }

    const created = [];
    for (const data of rows) {
      maxSeq += 1;
      const qcNo = `${prefix}${maxSeq}`;
      const row = await tx.qualityCheck.create({
        data: {
          userId,
          qcNo,
          qcDate: parseDateOrFallback(data.qcDate, new Date()),
          status: "COMPLETED",
          source: data.source ? String(data.source).trim() : "Purchase",
          sourceId: data.sourceId || null,
          takaNo: String(data.takaNo || "").trim(),
          barcode: data.barcode ? String(data.barcode).trim() : null,
          materialId: data.materialId || null,
          sku: String(data.sku || "").trim(),
          color: data.color ? String(data.color).trim() : null,
          category: data.category ? String(data.category).trim() : "Fabric",
          unit: data.unit ? String(data.unit).trim() : "MTR",
          partyName: data.partyName ? String(data.partyName).trim() : null,
          refNo: data.refNo ? String(data.refNo).trim() : null,
          refDate: parseDateOrFallback(data.refDate, null),
          qcType: data.rejected ? "Reject" : data.qcType || "Reduce",
          originalQty: Number(data.originalQty) || 0,
          originalRate: Number(data.originalRate) || 0,
          passedQty: Number(data.passedQty) || 0,
          failedQty: Number(data.failedQty) || 0,
          shortQty: Number(data.shortQty) || 0,
          rejectQty: data.rejected ? Number(data.originalQty) || 0 : Number(data.rejectQty) || 0,
          finalRate: Number(data.finalRate || data.originalRate) || 0,
          width: Number(data.width) || 0,
          gsm: Number(data.gsm) || 0,
          splitDetails: Array.isArray(data.splitDetails) ? data.splitDetails : [],
          preparedBy: data.preparedBy ? String(data.preparedBy).trim() : null,
          checkedBy: data.checkedBy ? String(data.checkedBy).trim() : null,
          remarks: data.remarks ? String(data.remarks).trim() : null,
          isIssued: Boolean(data.isIssued),
        },
      });
      created.push(row);
    }
    return created;
  });
};

export const updateQcRepo = async (id, userId, data) => {
  const existing = await prisma.qualityCheck.findFirst({
    where: { id, userId },
  });
  if (!existing) return null;
  if (existing.isIssued) {
    const err = new Error("Issued Quality Check records are read-only and cannot be edited.");
    err.statusCode = 400;
    throw err;
  }

  return prisma.qualityCheck.update({
    where: { id },
    data: {
      qcDate: parseDateOrFallback(data.qcDate, existing.qcDate),
      qcType: data.qcType || existing.qcType,
      passedQty:
        data.passedQty !== undefined ? Number(data.passedQty) || 0 : existing.passedQty,
      failedQty:
        data.failedQty !== undefined ? Number(data.failedQty) || 0 : existing.failedQty,
      shortQty:
        data.shortQty !== undefined ? Number(data.shortQty) || 0 : existing.shortQty,
      rejectQty:
        data.rejectQty !== undefined ? Number(data.rejectQty) || 0 : existing.rejectQty,
      finalRate:
        data.finalRate !== undefined ? Number(data.finalRate) || 0 : existing.finalRate,
      width: data.width !== undefined ? Number(data.width) || 0 : existing.width,
      gsm: data.gsm !== undefined ? Number(data.gsm) || 0 : existing.gsm,
      splitDetails: Array.isArray(data.splitDetails)
        ? data.splitDetails
        : existing.splitDetails,
      checkedBy:
        data.checkedBy !== undefined
          ? data.checkedBy
            ? String(data.checkedBy).trim()
            : null
          : existing.checkedBy,
      remarks:
        data.remarks !== undefined
          ? data.remarks
            ? String(data.remarks).trim()
            : null
          : existing.remarks,
    },
  });
};

export const deleteQcRepo = async (id, userId) => {
  const existing = await prisma.qualityCheck.findFirst({
    where: { id, userId },
  });
  if (!existing) return null;
  if (existing.isIssued) {
    const err = new Error("Issued Quality Check records cannot be deleted.");
    err.statusCode = 400;
    throw err;
  }

  await prisma.qualityCheck.delete({ where: { id } });
  return existing;
};
