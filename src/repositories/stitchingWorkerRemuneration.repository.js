import crypto from "crypto";
import prisma from "../config/prisma.js";

let tableEnsured = false;

export async function ensureStitchingWorkerRemunerationTable() {
  if (tableEnsured) return;
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "StitchingWorkerRemuneration" (
      "id" TEXT NOT NULL,
      "userId" TEXT NOT NULL,
      "remunerationNo" TEXT NOT NULL,
      "entryDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "periodStart" TIMESTAMP(3),
      "periodEnd" TIMESTAMP(3),
      "partyId" TEXT,
      "partyName" TEXT NOT NULL DEFAULT '',
      "partyMobile" TEXT NOT NULL DEFAULT '',
      "lotNo" TEXT NOT NULL DEFAULT '',
      "productSku" TEXT NOT NULL DEFAULT '',
      "rateMode" TEXT NOT NULL DEFAULT 'Part Rate',
      "items" JSONB NOT NULL DEFAULT '[]'::jsonb,
      "totalLots" INTEGER NOT NULL DEFAULT 0,
      "totalReturnedQty" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "totalShortQty" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "grossEarning" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "bonusAmount" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "deductionAmount" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "advanceAmount" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "netPayable" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "paidAmount" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "paymentMode" TEXT NOT NULL DEFAULT 'Cash',
      "paymentDate" TIMESTAMP(3),
      "status" TEXT NOT NULL DEFAULT 'Pending',
      "remarks" TEXT NOT NULL DEFAULT '',
      "preparedBy" TEXT NOT NULL DEFAULT '',
      "checkedBy" TEXT NOT NULL DEFAULT '',
      "matrixData" JSONB,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "StitchingWorkerRemuneration_pkey" PRIMARY KEY ("id")
    )
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "StitchingWorkerRemuneration_userId_idx"
    ON "StitchingWorkerRemuneration" ("userId")
  `);
  await prisma.$executeRawUnsafe(`
    ALTER TABLE "StitchingWorkerRemuneration"
    ADD COLUMN IF NOT EXISTS "lotNo" TEXT NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS "productSku" TEXT NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS "rateMode" TEXT NOT NULL DEFAULT 'Part Rate',
    ADD COLUMN IF NOT EXISTS "checkedBy" TEXT NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS "matrixData" JSONB
  `);
  tableEnsured = true;
}

const SWR_SELECT_COLS = `
  "id", "userId", "remunerationNo", "entryDate", "periodStart", "periodEnd",
  "partyId", "partyName", "partyMobile", "lotNo", "productSku", "rateMode", "items",
  "totalLots", "totalReturnedQty", "totalShortQty",
  "grossEarning", "bonusAmount", "deductionAmount", "advanceAmount",
  "netPayable", "paidAmount", "paymentMode", "paymentDate",
  "status", "remarks", "preparedBy", "checkedBy", "matrixData", "createdAt", "updatedAt"
`;

function getCurrentFinancialYearString() {
  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth() + 1;
  const startYear = month >= 4 ? year : year - 1;
  return `${startYear}-${startYear + 1}`;
}

async function computeNextRemunerationNo(userId) {
  const fy = getCurrentFinancialYearString();
  const prefix = `WR/${fy}/`;
  const rows = await prisma.$queryRawUnsafe(
    `SELECT "remunerationNo" FROM "StitchingWorkerRemuneration" WHERE "userId" = $1 ORDER BY "createdAt" DESC LIMIT 100`,
    userId
  );
  let maxSeq = 0;
  for (const r of rows || []) {
    const val = String(r.remunerationNo || "");
    if (val.startsWith(prefix)) {
      const seq = parseInt(val.slice(prefix.length), 10);
      if (Number.isFinite(seq) && seq > maxSeq) maxSeq = seq;
    }
  }
  return `${prefix}${maxSeq + 1}`;
}

async function safeQuery(sql, ...params) {
  try {
    const rows = await prisma.$queryRawUnsafe(sql, ...params);
    return Array.isArray(rows) ? rows : [];
  } catch {
    return [];
  }
}

async function fetchPreparedBySafely(userId) {
  const rows = await safeQuery(
    `SELECT "fullName", "username", "email" FROM "User" WHERE "id" = $1 LIMIT 1`,
    userId
  );
  if (rows[0]) {
    return String(rows[0].fullName || rows[0].username || rows[0].email || "").trim();
  }
  return "";
}

function parseDateOrNull(val) {
  if (!val) return null;
  const d = new Date(val);
  return Number.isNaN(d.getTime()) ? null : d;
}

function resolveRemunerationStatus(netPayable, paidAmount, explicit) {
  if (explicit === "Paid" && paidAmount >= netPayable) return "Paid";
  if (netPayable <= 0 && paidAmount <= 0 && explicit === "Paid") return "Paid";
  if (netPayable > 0 && paidAmount >= netPayable) return "Paid";
  if (paidAmount > 0) return "Partial";
  return "Pending";
}

function normalizeItems(rawItems) {
  const arr = Array.isArray(rawItems) ? rawItems : [];
  return arr.map((item) => {
    const returnedQty = Number(item?.returnedQty || 0);
    const shortQty = Number(item?.shortQty || 0);
    const rate = Number(item?.rate || 0);
    const shortDeduction = Number(item?.shortDeduction || 0);
    const earning = Number((returnedQty * rate).toFixed(2));
    return {
      lotNo: String(item?.lotNo || "").trim(),
      productSku: String(item?.productSku || "").trim(),
      returnDate: item?.returnDate || null,
      source: String(item?.source || "Return").trim(),
      returnedQty,
      shortQty,
      rate,
      earning,
      shortDeduction,
    };
  });
}

function mapRow(r) {
  return {
    ...r,
    totalLots: Number(r.totalLots || 0),
    totalReturnedQty: Number(r.totalReturnedQty || 0),
    totalShortQty: Number(r.totalShortQty || 0),
    grossEarning: Number(r.grossEarning || 0),
    bonusAmount: Number(r.bonusAmount || 0),
    deductionAmount: Number(r.deductionAmount || 0),
    advanceAmount: Number(r.advanceAmount || 0),
    netPayable: Number(r.netPayable || 0),
    paidAmount: Number(r.paidAmount || 0),
    items: Array.isArray(r.items) ? r.items : [],
  };
}

export async function getStitchingWorkerRemunerationsRepo(userId) {
  await ensureStitchingWorkerRemunerationTable();
  const [rows, nextRemunerationNo] = await Promise.all([
    prisma.$queryRawUnsafe(
      `SELECT ${SWR_SELECT_COLS}
       FROM "StitchingWorkerRemuneration"
       WHERE "userId" = $1
       ORDER BY "entryDate" DESC, "createdAt" DESC`,
      userId
    ),
    computeNextRemunerationNo(userId),
  ]);

  const records = (Array.isArray(rows) ? rows : []).map(mapRow);
  const summary = records.reduce(
    (acc, r) => {
      acc.totalVouchers += 1;
      acc.totalReturnedQty += r.totalReturnedQty;
      acc.totalShortQty += r.totalShortQty;
      acc.totalGrossEarning += r.grossEarning;
      acc.totalNetPayable += r.netPayable;
      acc.totalPaidAmount += r.paidAmount;
      acc.totalPendingAmount += Math.max(0, r.netPayable - r.paidAmount);
      return acc;
    },
    {
      totalVouchers: 0,
      totalReturnedQty: 0,
      totalShortQty: 0,
      totalGrossEarning: 0,
      totalNetPayable: 0,
      totalPaidAmount: 0,
      totalPendingAmount: 0,
    }
  );

  return { records, summary, nextRemunerationNo };
}

export async function getStitchingWorkerWorkSummaryRepo(
  userId,
  { partyName = "", partyId = "", startDate = "", endDate = "" } = {}
) {
  await ensureStitchingWorkerRemunerationTable();

  const [partiesTable, returns, deskReturns, issues] = await Promise.all([
    safeQuery(
      `SELECT "id", "name", "mobile" FROM "Party" WHERE "userId" = $1 ORDER BY "name" ASC`,
      userId
    ),
    safeQuery(
      `SELECT "id", "returnDate", "lotNo", "productSku", "partyId", "partyName",
              "partyMobile", "processRate", "lots", "bundles", "returnQty", "shortQty", "createdAt"
       FROM "StitchingReturn" WHERE "userId" = $1 ORDER BY "returnDate" ASC, "createdAt" ASC`,
      userId
    ),
    safeQuery(
      `SELECT "id", "entryDate", "lotNo", "productSku", "partyId", "partyName",
              "bundles", "receivedQty", "shortQty", "createdAt"
       FROM "StitchingReturnDesk" WHERE "userId" = $1 ORDER BY "entryDate" ASC, "createdAt" ASC`,
      userId
    ),
    safeQuery(
      `SELECT DISTINCT "partyId", "partyName", "partyMobile"
       FROM "StitchingIssue" WHERE "userId" = $1`,
      userId
    ),
  ]);

  const partyMap = new Map();
  const addParty = (id, name, mobile) => {
    const cleanName = String(name || "").trim();
    if (!cleanName) return;
    const key = cleanName.toLowerCase();
    if (!partyMap.has(key)) {
      partyMap.set(key, {
        id: id ? String(id) : null,
        name: cleanName,
        mobile: String(mobile || "").trim(),
      });
    } else {
      const existing = partyMap.get(key);
      if (!existing.id && id) existing.id = String(id);
      if (!existing.mobile && mobile) existing.mobile = String(mobile).trim();
    }
  };

  for (const p of partiesTable) addParty(p.id, p.name, p.mobile);
  for (const i of issues) addParty(i.partyId, i.partyName, i.partyMobile);
  for (const r of returns) addParty(r.partyId, r.partyName, r.partyMobile);
  for (const d of deskReturns) addParty(d.partyId, d.partyName, "");

  const parties = Array.from(partyMap.values()).sort((a, b) =>
    a.name.localeCompare(b.name)
  );

  const targetName = String(partyName || "").trim().toLowerCase();
  const targetId = String(partyId || "").trim();
  const startDt = parseDateOrNull(startDate);
  const endDt = parseDateOrNull(endDate);
  if (endDt) {
    endDt.setHours(23, 59, 59, 999);
  }

  const matchesWorkerAndRange = (recPartyId, recPartyName, recDate) => {
    if (!targetName && !targetId) return false;
    const idMatch = targetId && recPartyId && String(recPartyId) === targetId;
    const nameMatch =
      targetName && String(recPartyName || "").trim().toLowerCase() === targetName;
    if (!idMatch && !nameMatch) return false;

    const dt = parseDateOrNull(recDate);
    if (startDt && dt && dt < startDt) return false;
    if (endDt && dt && dt > endDt) return false;
    return true;
  };

  const lotMap = new Map();
  const addWork = ({ lotNo, productSku, returnDate, source, returnedQty, shortQty, rate }) => {
    const ln = String(lotNo || "").trim();
    if (!ln) return;
    const sku = String(productSku || "").trim();
    const key = `${ln}__${sku}__${source}`;
    const cur = lotMap.get(key) || {
      lotNo: ln,
      productSku: sku,
      returnDate: returnDate || null,
      source,
      returnedQty: 0,
      shortQty: 0,
      rate: Number(rate || 0),
      earning: 0,
      shortDeduction: 0,
    };
    cur.returnedQty += Number(returnedQty || 0);
    cur.shortQty += Number(shortQty || 0);
    if (!cur.rate && rate) cur.rate = Number(rate || 0);
    const dt = parseDateOrNull(returnDate);
    const curDt = parseDateOrNull(cur.returnDate);
    if (dt && (!curDt || dt > curDt)) cur.returnDate = returnDate;
    cur.earning = Number((cur.returnedQty * cur.rate).toFixed(2));
    lotMap.set(key, cur);
  };

  for (const r of returns) {
    const dtVal = r.returnDate || r.createdAt;
    if (!matchesWorkerAndRange(r.partyId, r.partyName, dtVal)) continue;
    const bundles = Array.isArray(r.bundles) ? r.bundles : [];
    const lots = Array.isArray(r.lots) ? r.lots : [];
    const rate = Number(r.processRate || 0);

    if (bundles.length > 0) {
      for (const b of bundles) {
        addWork({
          lotNo: b?.lotNo || r.lotNo || lots[0]?.lotNo,
          productSku: b?.productSku || r.productSku,
          returnDate: dtVal,
          source: "Return",
          returnedQty: Number(b?.returnQty || 0),
          shortQty: Number(b?.shortQty || 0),
          rate: Number(b?.rate ?? rate),
        });
      }
    } else if (lots.length > 0) {
      for (const l of lots) {
        addWork({
          lotNo: l?.lotNo || r.lotNo,
          productSku: l?.productSku || r.productSku,
          returnDate: dtVal,
          source: "Return",
          returnedQty: Number(l?.returnQty ?? r.returnQty ?? 0),
          shortQty: Number(l?.shortQty ?? r.shortQty ?? 0),
          rate,
        });
      }
    } else {
      addWork({
        lotNo: r.lotNo,
        productSku: r.productSku,
        returnDate: dtVal,
        source: "Return",
        returnedQty: Number(r.returnQty || 0),
        shortQty: Number(r.shortQty || 0),
        rate,
      });
    }
  }

  for (const d of deskReturns) {
    const dtVal = d.entryDate || d.createdAt;
    if (!matchesWorkerAndRange(d.partyId, d.partyName, dtVal)) continue;
    const bundles = Array.isArray(d.bundles) ? d.bundles : [];
    if (bundles.length > 0) {
      for (const b of bundles) {
        addWork({
          lotNo: b?.lotNo || d.lotNo,
          productSku: b?.productSku || d.productSku,
          returnDate: dtVal,
          source: "Return Desk",
          returnedQty: Number(b?.receivedQty || 0),
          shortQty: Number(b?.shortQty || 0),
          rate: 0,
        });
      }
    } else {
      addWork({
        lotNo: d.lotNo,
        productSku: d.productSku,
        returnDate: dtVal,
        source: "Return Desk",
        returnedQty: Number(d.receivedQty || 0),
        shortQty: Number(d.shortQty || 0),
        rate: 0,
      });
    }
  }

  const items = Array.from(lotMap.values()).sort((a, b) =>
    a.lotNo.localeCompare(b.lotNo)
  );

  const availableLotsMap = new Map();
  const addAvailableLot = (lotNo, productSku, partyName) => {
    const ln = String(lotNo || "").trim();
    if (!ln || availableLotsMap.has(ln)) return;
    availableLotsMap.set(ln, {
      lotNo: ln,
      productSku: String(productSku || "").trim(),
      partyName: String(partyName || "").trim(),
    });
  };
  for (const r of returns) {
    const bundles = Array.isArray(r.bundles) ? r.bundles : [];
    if (bundles.length > 0) {
      for (const b of bundles) addAvailableLot(b?.lotNo || r.lotNo, b?.productSku || r.productSku, r.partyName);
    } else {
      addAvailableLot(r.lotNo, r.productSku, r.partyName);
    }
  }
  for (const d of deskReturns) {
    const bundles = Array.isArray(d.bundles) ? d.bundles : [];
    if (bundles.length > 0) {
      for (const b of bundles) addAvailableLot(b?.lotNo || d.lotNo, b?.productSku || d.productSku, d.partyName);
    } else {
      addAvailableLot(d.lotNo, d.productSku, d.partyName);
    }
  }
  const lots = Array.from(availableLotsMap.values()).sort((a, b) =>
    a.lotNo.localeCompare(b.lotNo)
  );

  return { parties, items, lots };
}

function deriveItemsFromMatrix(matrixData, lotNo, productSku) {
  if (!matrixData || typeof matrixData !== "object") return null;
  const processes = Array.isArray(matrixData.processes) ? matrixData.processes : [];
  const allocations = matrixData.allocations && typeof matrixData.allocations === "object"
    ? matrixData.allocations
    : {};
  const rateByProc = new Map();
  for (const p of processes) {
    const pName = String(p?.processName || "").trim();
    if (pName) rateByProc.set(pName, Number(p?.rate || 0));
  }
  const out = [];
  for (const [bundleNo, procMap] of Object.entries(allocations)) {
    if (!procMap || typeof procMap !== "object") continue;
    for (const [processName, rows] of Object.entries(procMap)) {
      if (!Array.isArray(rows)) continue;
      const rate = rateByProc.get(processName) ?? 0;
      for (const r of rows) {
        const qty = Number(r?.qty || 0);
        const workerName = String(r?.workerName || "").trim();
        if (qty <= 0 && !workerName) continue;
        out.push({
          lotNo: String(lotNo || "").trim(),
          productSku: String(productSku || "").trim(),
          bundleNo: String(bundleNo || "").trim(),
          processName: String(processName || "").trim(),
          workerName,
          returnDate: null,
          source: processName,
          returnedQty: qty,
          shortQty: 0,
          rate,
          earning: Number((qty * rate).toFixed(2)),
          shortDeduction: 0,
        });
      }
    }
  }
  return out;
}

export async function createStitchingWorkerRemunerationRepo(userId, payload) {
  await ensureStitchingWorkerRemunerationTable();
  const id = crypto.randomUUID();
  const remunerationNo =
    String(payload?.remunerationNo || "").trim() ||
    (await computeNextRemunerationNo(userId));
  const entryDate = parseDateOrNull(payload?.entryDate) || new Date();
  const periodStart = parseDateOrNull(payload?.periodStart);
  const periodEnd = parseDateOrNull(payload?.periodEnd);
  const paymentDate = parseDateOrNull(payload?.paymentDate);
  const matrixData = payload?.matrixData && typeof payload.matrixData === "object"
    ? payload.matrixData
    : null;
  const lotNoInput = String(payload?.lotNo || "").trim();
  const skuInput = String(payload?.productSku || "").trim();
  const matrixItems = matrixData ? deriveItemsFromMatrix(matrixData, lotNoInput, skuInput) : null;
  const items = matrixItems && matrixItems.length > 0
    ? matrixItems
    : normalizeItems(payload?.items);

  const uniqueLots = new Set(items.map((i) => i.lotNo).filter(Boolean));
  const totalLots = uniqueLots.size || (lotNoInput ? 1 : items.length);
  const totalReturnedQty = items.reduce((s, i) => s + i.returnedQty, 0);
  const totalShortQty = items.reduce((s, i) => s + i.shortQty, 0);
  const grossEarning = Number(
    items.reduce((s, i) => s + i.earning, 0).toFixed(2)
  );
  const rowDeduction = items.reduce((s, i) => s + i.shortDeduction, 0);
  const bonusAmount = Number(payload?.bonusAmount || 0);
  const deductionAmount = Number(
    (payload?.deductionAmount !== undefined ? Number(payload.deductionAmount) : rowDeduction).toFixed(2)
  );
  const advanceAmount = Number(payload?.advanceAmount || 0);
  const netPayable = Math.max(
    0,
    Number((grossEarning + bonusAmount - deductionAmount - advanceAmount).toFixed(2))
  );
  const paidAmount = Number(payload?.paidAmount || 0);
  const status = resolveRemunerationStatus(netPayable, paidAmount, payload?.status);
  const preparedBy =
    String(payload?.preparedBy || "").trim() || (await fetchPreparedBySafely(userId));
  const checkedBy = String(payload?.checkedBy || "").trim();
  const lotNo = lotNoInput || items.map((i) => i.lotNo).filter(Boolean)[0] || "";
  const productSku = skuInput || items.map((i) => i.productSku).filter(Boolean)[0] || "";
  const rateMode = payload?.rateMode === "Full Rate" ? "Full Rate" : "Part Rate";

  const derivedPartyNames = Array.from(
    new Set(items.map((i) => String(i.workerName || "").trim()).filter(Boolean))
  ).join(", ");
  const partyName = String(payload?.partyName || "").trim() || derivedPartyNames;

  const rows = await prisma.$queryRawUnsafe(
    `INSERT INTO "StitchingWorkerRemuneration" (
       "id", "userId", "remunerationNo", "entryDate", "periodStart", "periodEnd",
       "partyId", "partyName", "partyMobile", "lotNo", "productSku", "rateMode", "items",
       "totalLots", "totalReturnedQty", "totalShortQty",
       "grossEarning", "bonusAmount", "deductionAmount", "advanceAmount",
       "netPayable", "paidAmount", "paymentMode", "paymentDate",
       "status", "remarks", "preparedBy", "checkedBy", "matrixData", "updatedAt"
     )
     VALUES (
       $1, $2, $3, $4, $5, $6,
       $7, $8, $9, $10, $11, $12, $13::jsonb,
       $14, $15, $16,
       $17, $18, $19, $20,
       $21, $22, $23, $24,
       $25, $26, $27, $28, $29::jsonb, CURRENT_TIMESTAMP
     )
     RETURNING ${SWR_SELECT_COLS}`,
    id,
    userId,
    remunerationNo,
    entryDate,
    periodStart,
    periodEnd,
    payload?.partyId ? String(payload.partyId) : null,
    partyName,
    String(payload?.partyMobile || "").trim(),
    lotNo,
    productSku,
    rateMode,
    JSON.stringify(items),
    totalLots,
    totalReturnedQty,
    totalShortQty,
    grossEarning,
    bonusAmount,
    deductionAmount,
    advanceAmount,
    netPayable,
    paidAmount,
    String(payload?.paymentMode || "Cash").trim(),
    paymentDate,
    status,
    String(payload?.remarks || "").trim(),
    preparedBy,
    checkedBy,
    matrixData ? JSON.stringify(matrixData) : null
  );

  return mapRow(rows[0]);
}

export async function updateStitchingWorkerRemunerationRepo(userId, id, payload) {
  await ensureStitchingWorkerRemunerationTable();
  const existingRows = await prisma.$queryRawUnsafe(
    `SELECT ${SWR_SELECT_COLS} FROM "StitchingWorkerRemuneration" WHERE "id" = $1 AND "userId" = $2 LIMIT 1`,
    id,
    userId
  );
  if (!existingRows?.length) {
    const err = new Error("Worker remuneration record not found.");
    err.statusCode = 404;
    throw err;
  }
  const prev = mapRow(existingRows[0]);

  const items = payload?.items ? normalizeItems(payload.items) : prev.items;
  const uniqueLots = new Set(items.map((i) => i.lotNo).filter(Boolean));
  const totalLots = uniqueLots.size || items.length;
  const totalReturnedQty = items.reduce((s, i) => s + i.returnedQty, 0);
  const totalShortQty = items.reduce((s, i) => s + i.shortQty, 0);
  const grossEarning = Number(items.reduce((s, i) => s + i.earning, 0).toFixed(2));
  const bonusAmount =
    payload?.bonusAmount !== undefined ? Number(payload.bonusAmount) : prev.bonusAmount;
  const deductionAmount =
    payload?.deductionAmount !== undefined
      ? Number(payload.deductionAmount)
      : prev.deductionAmount;
  const advanceAmount =
    payload?.advanceAmount !== undefined ? Number(payload.advanceAmount) : prev.advanceAmount;
  const netPayable = Math.max(
    0,
    Number((grossEarning + bonusAmount - deductionAmount - advanceAmount).toFixed(2))
  );
  const paidAmount =
    payload?.paidAmount !== undefined ? Number(payload.paidAmount) : prev.paidAmount;
  const status = resolveRemunerationStatus(netPayable, paidAmount, payload?.status);

  const entryDate = payload?.entryDate ? parseDateOrNull(payload.entryDate) : prev.entryDate;
  const periodStart =
    payload?.periodStart !== undefined ? parseDateOrNull(payload.periodStart) : prev.periodStart;
  const periodEnd =
    payload?.periodEnd !== undefined ? parseDateOrNull(payload.periodEnd) : prev.periodEnd;
  const paymentDate =
    payload?.paymentDate !== undefined ? parseDateOrNull(payload.paymentDate) : prev.paymentDate;

  const lotNo =
    payload?.lotNo !== undefined
      ? String(payload.lotNo || "").trim()
      : prev.lotNo || items.map((i) => i.lotNo).filter(Boolean)[0] || "";
  const productSku =
    payload?.productSku !== undefined
      ? String(payload.productSku || "").trim()
      : prev.productSku || items.map((i) => i.productSku).filter(Boolean)[0] || "";
  const rateMode =
    payload?.rateMode !== undefined
      ? payload.rateMode === "Full Rate"
        ? "Full Rate"
        : "Part Rate"
      : prev.rateMode || "Part Rate";

  const matrixData =
    payload?.matrixData !== undefined
      ? payload.matrixData
      : prev.matrixData ?? null;
  const matrixItems =
    payload?.matrixData && typeof payload.matrixData === "object"
      ? deriveItemsFromMatrix(payload.matrixData, lotNo, productSku)
      : null;
  const effectiveItems = matrixItems && matrixItems.length > 0 ? matrixItems : items;
  const effectiveReturnedQty = effectiveItems.reduce((s, i) => s + Number(i.returnedQty || 0), 0);
  const effectiveGross = Number(
    effectiveItems.reduce((s, i) => s + Number(i.earning || 0), 0).toFixed(2)
  );
  const effectiveNet = Math.max(
    0,
    Number((effectiveGross + bonusAmount - deductionAmount - advanceAmount).toFixed(2))
  );
  const effectiveStatus = resolveRemunerationStatus(effectiveNet, paidAmount, payload?.status);
  const checkedBy =
    payload?.checkedBy !== undefined
      ? String(payload.checkedBy || "").trim()
      : prev.checkedBy || "";
  const derivedPartyNames = Array.from(
    new Set(effectiveItems.map((i) => String(i.workerName || "").trim()).filter(Boolean))
  ).join(", ");
  const nextPartyName =
    payload?.partyName !== undefined
      ? String(payload.partyName || "").trim()
      : derivedPartyNames || prev.partyName;

  const rows = await prisma.$queryRawUnsafe(
    `UPDATE "StitchingWorkerRemuneration"
     SET "entryDate" = $1,
         "periodStart" = $2,
         "periodEnd" = $3,
         "partyId" = $4,
         "partyName" = $5,
         "partyMobile" = $6,
         "lotNo" = $7,
         "productSku" = $8,
         "rateMode" = $9,
         "items" = $10::jsonb,
         "totalLots" = $11,
         "totalReturnedQty" = $12,
         "totalShortQty" = $13,
         "grossEarning" = $14,
         "bonusAmount" = $15,
         "deductionAmount" = $16,
         "advanceAmount" = $17,
         "netPayable" = $18,
         "paidAmount" = $19,
         "paymentMode" = $20,
         "paymentDate" = $21,
         "status" = $22,
         "remarks" = $23,
         "checkedBy" = $24,
         "matrixData" = $25::jsonb,
         "updatedAt" = CURRENT_TIMESTAMP
     WHERE "id" = $26 AND "userId" = $27
     RETURNING ${SWR_SELECT_COLS}`,
    entryDate,
    periodStart,
    periodEnd,
    payload?.partyId !== undefined ? (payload.partyId ? String(payload.partyId) : null) : prev.partyId,
    nextPartyName,
    payload?.partyMobile !== undefined ? String(payload.partyMobile || "").trim() : prev.partyMobile,
    lotNo,
    productSku,
    rateMode,
    JSON.stringify(effectiveItems),
    totalLots,
    effectiveReturnedQty,
    totalShortQty,
    effectiveGross,
    bonusAmount,
    deductionAmount,
    advanceAmount,
    effectiveNet,
    paidAmount,
    payload?.paymentMode !== undefined ? String(payload.paymentMode || "Cash").trim() : prev.paymentMode,
    paymentDate,
    effectiveStatus,
    payload?.remarks !== undefined ? String(payload.remarks || "").trim() : prev.remarks,
    checkedBy,
    matrixData ? JSON.stringify(matrixData) : null,
    id,
    userId
  );

  return mapRow(rows[0]);
}

export async function autoGenerateStitchingWorkerRemunerationRepo(userId, payload = {}) {
  await ensureStitchingWorkerRemunerationTable();
  const rateMode = payload?.rateMode === "Full Rate" ? "Full Rate" : "Part Rate";
  const defaultRate = Number(payload?.defaultRate || 0);
  const startDt = parseDateOrNull(payload?.startDate);
  const endDt = parseDateOrNull(payload?.endDate);
  if (endDt) endDt.setHours(23, 59, 59, 999);

  const [existingRows, returns, deskReturns] = await Promise.all([
    safeQuery(
      `SELECT "lotNo" FROM "StitchingWorkerRemuneration" WHERE "userId" = $1`,
      userId
    ),
    safeQuery(
      `SELECT "id", "returnDate", "lotNo", "productSku", "partyId", "partyName",
              "partyMobile", "processRate", "lots", "bundles", "returnQty", "shortQty", "createdAt"
       FROM "StitchingReturn" WHERE "userId" = $1 ORDER BY "returnDate" ASC, "createdAt" ASC`,
      userId
    ),
    safeQuery(
      `SELECT "id", "entryDate", "lotNo", "productSku", "partyId", "partyName",
              "bundles", "receivedQty", "shortQty", "createdAt"
       FROM "StitchingReturnDesk" WHERE "userId" = $1 ORDER BY "entryDate" ASC, "createdAt" ASC`,
      userId
    ),
  ]);

  const existingLots = new Set(
    existingRows.map((r) => String(r.lotNo || "").trim().toLowerCase()).filter(Boolean)
  );
  const selectedLots = Array.isArray(payload?.lotNos) && payload.lotNos.length > 0
    ? new Set(payload.lotNos.map((l) => String(l || "").trim().toLowerCase()).filter(Boolean))
    : null;

  const perLot = new Map();
  const addEntry = ({ lotNo, productSku, partyId, partyName, partyMobile, returnDate, source, returnedQty, shortQty, rate }) => {
    const ln = String(lotNo || "").trim();
    if (!ln) return;
    if (selectedLots && !selectedLots.has(ln.toLowerCase())) return;
    if (!selectedLots && existingLots.has(ln.toLowerCase())) return;
    const dt = parseDateOrNull(returnDate);
    if (startDt && dt && dt < startDt) return;
    if (endDt && dt && dt > endDt) return;

    const cur = perLot.get(ln) || {
      lotNo: ln,
      productSku: String(productSku || "").trim(),
      partyId: partyId ? String(partyId) : null,
      partyName: String(partyName || "").trim(),
      partyMobile: String(partyMobile || "").trim(),
      returnDate: returnDate || new Date().toISOString(),
      source,
      returnedQty: 0,
      shortQty: 0,
      rate: Number(rate || defaultRate || 0),
    };
    cur.returnedQty += Number(returnedQty || 0);
    cur.shortQty += Number(shortQty || 0);
    if (!cur.productSku && productSku) cur.productSku = String(productSku).trim();
    if (!cur.partyName && partyName) cur.partyName = String(partyName).trim();
    if (!cur.rate && rate) cur.rate = Number(rate);
    perLot.set(ln, cur);
  };

  for (const r of returns) {
    const dtVal = r.returnDate || r.createdAt;
    const bundles = Array.isArray(r.bundles) ? r.bundles : [];
    const rate = Number(r.processRate || defaultRate || 0);
    if (bundles.length > 0) {
      for (const b of bundles) {
        addEntry({
          lotNo: b?.lotNo || r.lotNo,
          productSku: b?.productSku || r.productSku,
          partyId: r.partyId,
          partyName: r.partyName,
          partyMobile: r.partyMobile,
          returnDate: dtVal,
          source: "Return",
          returnedQty: Number(b?.returnQty || 0),
          shortQty: Number(b?.shortQty || 0),
          rate: Number(b?.rate ?? rate),
        });
      }
    } else {
      addEntry({
        lotNo: r.lotNo,
        productSku: r.productSku,
        partyId: r.partyId,
        partyName: r.partyName,
        partyMobile: r.partyMobile,
        returnDate: dtVal,
        source: "Return",
        returnedQty: Number(r.returnQty || 0),
        shortQty: Number(r.shortQty || 0),
        rate,
      });
    }
  }

  for (const d of deskReturns) {
    const dtVal = d.entryDate || d.createdAt;
    const bundles = Array.isArray(d.bundles) ? d.bundles : [];
    if (bundles.length > 0) {
      for (const b of bundles) {
        addEntry({
          lotNo: b?.lotNo || d.lotNo,
          productSku: b?.productSku || d.productSku,
          partyId: d.partyId,
          partyName: d.partyName,
          partyMobile: "",
          returnDate: dtVal,
          source: "Return Desk",
          returnedQty: Number(b?.receivedQty || 0),
          shortQty: Number(b?.shortQty || 0),
          rate: defaultRate,
        });
      }
    } else {
      addEntry({
        lotNo: d.lotNo,
        productSku: d.productSku,
        partyId: d.partyId,
        partyName: d.partyName,
        partyMobile: "",
        returnDate: dtVal,
        source: "Return Desk",
        returnedQty: Number(d.receivedQty || 0),
        shortQty: Number(d.shortQty || 0),
        rate: defaultRate,
      });
    }
  }

  const created = [];
  for (const entry of perLot.values()) {
    const row = await createStitchingWorkerRemunerationRepo(userId, {
      entryDate: payload?.remunerationDate || entry.returnDate,
      periodStart: payload?.startDate || null,
      periodEnd: payload?.endDate || null,
      partyId: entry.partyId,
      partyName: entry.partyName,
      partyMobile: entry.partyMobile,
      lotNo: entry.lotNo,
      productSku: entry.productSku,
      rateMode,
      items: [
        {
          lotNo: entry.lotNo,
          productSku: entry.productSku,
          returnDate: entry.returnDate,
          source: entry.source,
          returnedQty: entry.returnedQty,
          shortQty: entry.shortQty,
          rate: entry.rate,
          shortDeduction: 0,
        },
      ],
    });
    created.push(row);
  }

  return { createdCount: created.length, records: created };
}

export async function deleteStitchingWorkerRemunerationRepo(userId, id) {
  await ensureStitchingWorkerRemunerationTable();
  const rows = await prisma.$queryRawUnsafe(
    `DELETE FROM "StitchingWorkerRemuneration" WHERE "id" = $1 AND "userId" = $2 RETURNING "id"`,
    id,
    userId
  );
  if (!rows?.length) {
    const err = new Error("Worker remuneration record not found.");
    err.statusCode = 404;
    throw err;
  }
  return { id };
}

export async function getCreateMetaRepo(userId) {
  await ensureStitchingWorkerRemunerationTable();
  const [
    nextRemunerationNo,
    preparedBy,
    targets,
    cuttingReturns,
    stitchingIssues,
    partiesTable,
    employees,
    subWorkers,
    users,
  ] = await Promise.all([
    computeNextRemunerationNo(userId),
    fetchPreparedBySafely(userId),
    safeQuery(
      `SELECT "lotNo", "productSku", "category", "imageUrl", "partyName"
       FROM "ProductionTarget" WHERE "userId" = $1 ORDER BY "createdAt" DESC`,
      userId
    ),
    safeQuery(
      `SELECT "lotNo", "productSku", "partyName"
       FROM "CuttingReturn" WHERE "userId" = $1 ORDER BY "createdAt" DESC`,
      userId
    ),
    safeQuery(
      `SELECT "lotNo", "productSku", "partyName"
       FROM "StitchingIssue" WHERE "userId" = $1 ORDER BY "createdAt" DESC`,
      userId
    ),
    safeQuery(
      `SELECT "id", "name", "mobile" FROM "Party" WHERE "userId" = $1 ORDER BY "name" ASC`,
      userId
    ),
    safeQuery(
      `SELECT "id", "name", "mobile" FROM "Employee" WHERE "userId" = $1 ORDER BY "name" ASC`,
      userId
    ),
    safeQuery(
      `SELECT DISTINCT "workerId", "workerName", "masterName"
       FROM "SubStitchingIssueReturn" WHERE "userId" = $1`,
      userId
    ),
    safeQuery(
      `SELECT "id", "fullName", "username", "email" FROM "User" ORDER BY "fullName" ASC LIMIT 50`
    ),
  ]);

  const lotMap = new Map();
  const addLot = (lotNo, productSku, category, imageUrl, partyName) => {
    const ln = String(lotNo || "").trim();
    if (!ln) return;
    if (!lotMap.has(ln)) {
      lotMap.set(ln, {
        lotNo: ln,
        productSku: String(productSku || "").trim(),
        category: String(category || "").trim(),
        imageUrl: imageUrl || null,
        partyName: String(partyName || "").trim(),
      });
    } else {
      const cur = lotMap.get(ln);
      if (!cur.productSku && productSku) cur.productSku = String(productSku).trim();
      if (!cur.category && category) cur.category = String(category).trim();
      if (!cur.imageUrl && imageUrl) cur.imageUrl = imageUrl;
      if (!cur.partyName && partyName) cur.partyName = String(partyName).trim();
    }
  };
  for (const t of targets) addLot(t.lotNo, t.productSku, t.category, t.imageUrl, t.partyName);
  for (const c of cuttingReturns) addLot(c.lotNo, c.productSku, "", null, c.partyName);
  for (const s of stitchingIssues) addLot(s.lotNo, s.productSku, "", null, s.partyName);

  const workerMap = new Map();
  const addWorker = (id, name, mobile) => {
    const clean = String(name || "").trim();
    if (!clean) return;
    const key = clean.toLowerCase();
    if (!workerMap.has(key)) {
      workerMap.set(key, { id: id ? String(id) : null, name: clean, mobile: String(mobile || "").trim() });
    }
  };
  for (const e of employees) addWorker(e.id, e.name, e.mobile);
  for (const s of subWorkers) {
    addWorker(s.workerId, s.workerName, "");
    addWorker(null, s.masterName, "");
  }
  for (const p of partiesTable) addWorker(p.id, p.name, p.mobile);

  const checkedByUsers = Array.from(
    new Set(
      users
        .map((u) => String(u.fullName || u.username || u.email || "").trim())
        .filter(Boolean)
    )
  );

  return {
    nextRemunerationNo,
    preparedBy,
    lots: Array.from(lotMap.values()).sort((a, b) => a.lotNo.localeCompare(b.lotNo)),
    workers: Array.from(workerMap.values()).sort((a, b) => a.name.localeCompare(b.name)),
    checkedByUsers,
  };
}

export async function getLotBundleDataRepo(userId, lotNo, excludeId = "") {
  await ensureStitchingWorkerRemunerationTable();
  const targetLot = String(lotNo || "").trim();
  if (!targetLot) {
    return { lotMeta: null, bundles: [], processes: [], pastQtyMap: {} };
  }

  const [targets, cuttingReturns, stitchingIssues, subRecords, products, existingWrs] =
    await Promise.all([
      safeQuery(
        `SELECT "lotNo", "productSku", "category", "color", "imageUrl", "partyName", "sizeDetails"
         FROM "ProductionTarget" WHERE "userId" = $1 AND "lotNo" = $2 LIMIT 1`,
        userId,
        targetLot
      ),
      safeQuery(
        `SELECT "lotNo", "productSku", "partyName", "bundles"
         FROM "CuttingReturn" WHERE "userId" = $1 ORDER BY "createdAt" DESC`,
        userId
      ),
      safeQuery(
        `SELECT "lotNo", "productSku", "partyName", "bundles"
         FROM "StitchingIssue" WHERE "userId" = $1 ORDER BY "createdAt" DESC`,
        userId
      ),
      safeQuery(
        `SELECT "lotNo", "productSku", "processName", "bundles"
         FROM "SubStitchingIssueReturn" WHERE "userId" = $1 ORDER BY "createdAt" ASC`,
        userId
      ),
      prisma.product
        .findMany({
          where: { userId },
          select: {
            masterSku: true,
            sku: true,
            brand: true,
            category: true,
            imageUrl: true,
            imgfileurl: true,
            variants: { select: { variantSku: true, imageUrl: true, imgfileurl: true } },
          },
        })
        .catch(() => []),
      safeQuery(
        `SELECT "id", "lotNo", "items", "matrixData"
         FROM "StitchingWorkerRemuneration" WHERE "userId" = $1 AND "lotNo" = $2`,
        userId,
        targetLot
      ),
    ]);

  const tgt = targets[0] || null;
  let productSku = String(tgt?.productSku || "").trim();
  let category = String(tgt?.category || "").trim();
  let partyName = String(tgt?.partyName || "").trim();
  let imageUrl = tgt?.imageUrl || null;
  let brand = "";

  const bundleMap = new Map();
  const addBundle = (bundleNo, qty) => {
    const bNo = String(bundleNo || "").trim();
    const q = Number(qty || 0);
    if (!bNo || q <= 0) return;
    if (!bundleMap.has(bNo)) {
      bundleMap.set(bNo, { bundleNo: bNo, qty: q });
    }
  };

  for (const cr of cuttingReturns) {
    const crBundles = Array.isArray(cr.bundles) ? cr.bundles : [];
    const matchesLot = String(cr.lotNo || "").trim() === targetLot;
    for (const b of crBundles) {
      const bLot = String(b?.lotNo || cr.lotNo || "").trim();
      if (bLot === targetLot) {
        if (!productSku && (b?.productSku || cr.productSku)) {
          productSku = String(b?.productSku || cr.productSku).trim();
        }
        if (!partyName && cr.partyName) partyName = String(cr.partyName).trim();
        addBundle(b?.bundleNo || b?.size, b?.returnQty ?? b?.qty ?? b?.bundleQty ?? 0);
      }
    }
    if (matchesLot && !productSku && cr.productSku) {
      productSku = String(cr.productSku).trim();
    }
  }

  for (const si of stitchingIssues) {
    const siBundles = Array.isArray(si.bundles) ? si.bundles : [];
    for (const b of siBundles) {
      const bLot = String(b?.lotNo || si.lotNo || "").trim();
      if (bLot === targetLot) {
        if (!productSku && (b?.productSku || si.productSku)) {
          productSku = String(b?.productSku || si.productSku).trim();
        }
        if (!partyName && si.partyName) partyName = String(si.partyName).trim();
        addBundle(b?.bundleNo || b?.size, b?.qty ?? b?.bundleQty ?? 0);
      }
    }
  }

  const processMap = new Map();
  for (const sr of subRecords) {
    const srBundles = Array.isArray(sr.bundles) ? sr.bundles : [];
    const srLotMatch = String(sr.lotNo || "").trim() === targetLot;
    let hasBundleMatch = false;
    for (const b of srBundles) {
      const bLot = String(b?.lotNo || sr.lotNo || "").trim();
      if (bLot === targetLot) {
        hasBundleMatch = true;
        addBundle(b?.bundleNo || b?.size, b?.qty ?? b?.receivedQty ?? 0);
      }
    }
    if (srLotMatch || hasBundleMatch) {
      const pName = String(sr.processName || "").trim();
      if (pName && !processMap.has(pName)) {
        processMap.set(pName, { processName: pName, rate: 0 });
      }
    }
  }

  // Fallback to ProductionTarget sizeDetails if no bundles found yet
  if (bundleMap.size === 0 && Array.isArray(tgt?.sizeDetails)) {
    for (const sd of tgt.sizeDetails) {
      const sizeLabel = String(sd?.size || sd?.sizeName || "").trim();
      const q = Number(sd?.qty || sd?.totalQty || 0);
      if (sizeLabel && q > 0) addBundle(`${sizeLabel}-1`, q);
    }
  }

  // Resolve brand/category/imageUrl from Product if needed
  if (productSku) {
    const skuLow = productSku.toLowerCase();
    for (const p of Array.isArray(products) ? products : []) {
      const mLow = String(p.masterSku || "").trim().toLowerCase();
      const sLow = String(p.sku || "").trim().toLowerCase();
      const matchedVariant = (p.variants || []).find(
        (v) => String(v.variantSku || "").trim().toLowerCase() === skuLow
      );
      if (
        matchedVariant ||
        (mLow && (skuLow === mLow || skuLow.startsWith(`${mLow}-`))) ||
        (sLow && skuLow === sLow)
      ) {
        if (!brand && p.brand) brand = String(p.brand).trim();
        if (!category && p.category) category = String(p.category).trim();
        if (!imageUrl) {
          imageUrl =
            matchedVariant?.imageUrl ||
            matchedVariant?.imgfileurl ||
            p.imageUrl ||
            p.imgfileurl ||
            null;
        }
        break;
      }
    }
  }

  const processes =
    processMap.size > 0
      ? Array.from(processMap.values())
      : [{ processName: "SN", rate: 0 }];

  const pastQtyMap = {};
  for (const wr of existingWrs) {
    if (excludeId && String(wr.id) === String(excludeId)) continue;
    const items = Array.isArray(wr.items) ? wr.items : [];
    for (const it of items) {
      const bNo = String(it?.bundleNo || "").trim();
      const pName = String(it?.processName || it?.source || "").trim();
      const q = Number(it?.returnedQty || it?.qty || 0);
      if (!bNo || !pName || q <= 0) continue;
      if (!pastQtyMap[pName]) pastQtyMap[pName] = {};
      pastQtyMap[pName][bNo] = (pastQtyMap[pName][bNo] || 0) + q;
    }
  }

  return {
    lotMeta: {
      lotNo: targetLot,
      productSku,
      category,
      partyName,
      brand,
      imageUrl,
    },
    bundles: Array.from(bundleMap.values()),
    processes,
    pastQtyMap,
  };
}

export async function getStitchingWorkerRemunerationByIdRepo(userId, id) {
  await ensureStitchingWorkerRemunerationTable();
  const rows = await prisma.$queryRawUnsafe(
    `SELECT ${SWR_SELECT_COLS} FROM "StitchingWorkerRemuneration" WHERE "id" = $1 AND "userId" = $2 LIMIT 1`,
    id,
    userId
  );
  if (!rows?.length) {
    const err = new Error("Worker remuneration record not found.");
    err.statusCode = 404;
    throw err;
  }
  const record = mapRow(rows[0]);

  let lotMeta = {
    lotNo: record.lotNo || "",
    productSku: record.productSku || "",
    category: "",
    color: "",
    partyName: record.partyName || "",
    brand: "",
    imageUrl: null,
  };

  if (record.lotNo) {
    const [targets, products] = await Promise.all([
      safeQuery(
        `SELECT "lotNo", "productSku", "category", "color", "imageUrl", "partyName"
         FROM "ProductionTarget" WHERE "userId" = $1 AND "lotNo" = $2 LIMIT 1`,
        userId,
        record.lotNo
      ),
      prisma.product
        .findMany({
          where: { userId },
          select: {
            masterSku: true,
            sku: true,
            brand: true,
            category: true,
            imageUrl: true,
            imgfileurl: true,
            variants: { select: { variantSku: true, imageUrl: true, imgfileurl: true } },
          },
        })
        .catch(() => []),
    ]);

    const tgt = targets[0];
    if (tgt) {
      lotMeta.productSku = lotMeta.productSku || String(tgt.productSku || "").trim();
      lotMeta.category = String(tgt.category || "").trim();
      lotMeta.color = String(tgt.color || "").trim();
      lotMeta.partyName = String(tgt.partyName || lotMeta.partyName || "").trim();
      lotMeta.imageUrl = tgt.imageUrl || null;
    }

    if (lotMeta.productSku) {
      const skuLow = lotMeta.productSku.toLowerCase();
      for (const p of Array.isArray(products) ? products : []) {
        const mLow = String(p.masterSku || "").trim().toLowerCase();
        const sLow = String(p.sku || "").trim().toLowerCase();
        const matchedVariant = (p.variants || []).find(
          (v) => String(v.variantSku || "").trim().toLowerCase() === skuLow
        );
        if (
          matchedVariant ||
          (mLow && (skuLow === mLow || skuLow.startsWith(`${mLow}-`))) ||
          (sLow && skuLow === sLow)
        ) {
          if (!lotMeta.brand && p.brand) lotMeta.brand = String(p.brand).trim();
          if (!lotMeta.category && p.category) lotMeta.category = String(p.category).trim();
          if (!lotMeta.imageUrl) {
            lotMeta.imageUrl =
              matchedVariant?.imageUrl ||
              matchedVariant?.imgfileurl ||
              p.imageUrl ||
              p.imgfileurl ||
              null;
          }
          break;
        }
      }
    }
  }

  return { record, lotMeta };
}
