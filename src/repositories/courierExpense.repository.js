import crypto from "crypto";
import * as XLSX from "xlsx";
import prisma from "../config/prisma.js";

let tableEnsured = false;

async function ensureCourierExpenseTable() {
  if (tableEnsured) return;
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "CourierExpense" (
      "id" TEXT NOT NULL,
      "userId" TEXT NOT NULL,
      "date" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "courierPartner" TEXT NOT NULL,
      "orderNo" TEXT NOT NULL,
      "invoiceNo" TEXT,
      "trackingNo" TEXT,
      "weight" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "amount" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "mode" TEXT NOT NULL DEFAULT 'Manual',
      "preparedBy" TEXT,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "CourierExpense_pkey" PRIMARY KEY ("id")
    )
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "CourierExpense_userId_idx" ON "CourierExpense" ("userId")
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "CourierExpense_userId_date_idx" ON "CourierExpense" ("userId", "date")
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "CourierExpense_userId_courierPartner_idx" ON "CourierExpense" ("userId", "courierPartner")
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "CourierExpense_orderNo_idx" ON "CourierExpense" ("orderNo")
  `);
  tableEnsured = true;
}

function parseDateValue(val) {
  if (!val) return new Date();
  if (val instanceof Date && !Number.isNaN(val.getTime())) return val;
  const s = String(val).trim();
  const ddMmYyyy = s.match(/^(\d{2})-(\d{2})-(\d{4})$/);
  if (ddMmYyyy) {
    const d = new Date(`${ddMmYyyy[3]}-${ddMmYyyy[2]}-${ddMmYyyy[1]}T00:00:00.000Z`);
    if (!Number.isNaN(d.getTime())) return d;
  }
  const parsed = new Date(s);
  return Number.isNaN(parsed.getTime()) ? new Date() : parsed;
}

function formatDateDdMmYyyy(val) {
  if (!val) return "";
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n) => String(n).padStart(2, "0");
  return `${pad(d.getDate())}-${pad(d.getMonth() + 1)}-${d.getFullYear()}`;
}

function normalizeRowKeys(row) {
  const map = new Map();
  for (const [k, v] of Object.entries(row || {})) {
    map.set(String(k).trim().toLowerCase().replace(/[^a-z0-9]/g, ""), v);
  }
  return map;
}

function sanitizePayload(payload = {}) {
  const courierPartner = String(payload.courierPartner || "").trim();
  const orderNo = String(payload.orderNo || "").trim();
  const invoiceNo = payload.invoiceNo ? String(payload.invoiceNo).trim() : null;
  const trackingNo = payload.trackingNo ? String(payload.trackingNo).trim() : null;
  const date = parseDateValue(payload.date);
  const rawWeight = Number(payload.weight ?? 0);
  const weight = Number.isFinite(rawWeight) ? rawWeight : 0;
  const rawAmount = Number(payload.amount ?? 0);
  const amount = Number.isFinite(rawAmount) ? rawAmount : 0;

  if (!courierPartner) {
    const err = new Error("Courier Partner is required.");
    err.statusCode = 400;
    throw err;
  }
  if (!orderNo) {
    const err = new Error("Order No is required.");
    err.statusCode = 400;
    throw err;
  }
  if (weight < 0) {
    const err = new Error("Weight cannot be negative.");
    err.statusCode = 400;
    throw err;
  }
  if (amount < 0) {
    const err = new Error("Amount cannot be negative.");
    err.statusCode = 400;
    throw err;
  }

  return {
    date,
    courierPartner,
    orderNo,
    invoiceNo,
    trackingNo,
    weight,
    amount,
  };
}

async function getCourierPartnerOptions(userId) {
  const rows = await prisma.courierPartner
    .findMany({
      where: { userId, isDeleted: false },
      select: { name: true },
      orderBy: [{ servicePriority: "asc" }, { name: "asc" }],
    })
    .catch(() => []);

  const map = new Map();
  for (const r of rows) {
    const name = r?.name?.trim();
    if (name && !map.has(name.toLowerCase())) {
      map.set(name.toLowerCase(), name);
    }
  }
  return Array.from(map.values());
}

export const getCourierExpensesRepo = async (
  userId,
  { search = "", courierPartner = "", startDate = "", endDate = "", page = 1, limit = 10 } = {}
) => {
  await ensureCourierExpenseTable();

  const safePage = Math.max(1, Number(page) || 1);
  const safeLimit = Math.min(200, Math.max(1, Number(limit) || 10));
  const offset = (safePage - 1) * safeLimit;

  const conditions = [`"userId" = $1`];
  const params = [userId];

  const q = String(search || "").trim();
  if (q) {
    params.push(`%${q}%`);
    const idx = params.length;
    conditions.push(`(
      "courierPartner" ILIKE $${idx} OR
      "orderNo" ILIKE $${idx} OR
      COALESCE("invoiceNo", '') ILIKE $${idx} OR
      COALESCE("trackingNo", '') ILIKE $${idx} OR
      COALESCE("mode", '') ILIKE $${idx} OR
      COALESCE("preparedBy", '') ILIKE $${idx}
    )`);
  }

  const cp = String(courierPartner || "").trim();
  if (cp && cp.toLowerCase() !== "all") {
    params.push(cp);
    conditions.push(`LOWER(TRIM("courierPartner")) = LOWER(TRIM($${params.length}))`);
  }

  if (startDate && String(startDate).trim()) {
    const start = new Date(`${String(startDate).trim()}T00:00:00.000Z`);
    if (!Number.isNaN(start.getTime())) {
      params.push(start);
      conditions.push(`"date" >= $${params.length}`);
    }
  }

  if (endDate && String(endDate).trim()) {
    const end = new Date(`${String(endDate).trim()}T23:59:59.999Z`);
    if (!Number.isNaN(end.getTime())) {
      params.push(end);
      conditions.push(`"date" <= $${params.length}`);
    }
  }

  const whereClause = `WHERE ${conditions.join(" AND ")}`;

  const [aggRows, records, courierPartners] = await Promise.all([
    prisma.$queryRawUnsafe(
      `SELECT COUNT(*)::int AS total,
              COALESCE(SUM("weight"), 0)::double precision AS "totalWeight",
              COALESCE(SUM("amount"), 0)::double precision AS "totalAmount"
       FROM "CourierExpense" ${whereClause}`,
      ...params
    ),
    prisma.$queryRawUnsafe(
      `SELECT * FROM "CourierExpense" ${whereClause}
       ORDER BY "date" DESC, "createdAt" DESC
       LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      ...params,
      safeLimit,
      offset
    ),
    getCourierPartnerOptions(userId),
  ]);

  const total = Number(aggRows?.[0]?.total || 0);
  return {
    records: Array.isArray(records) ? records : [],
    total,
    page: safePage,
    limit: safeLimit,
    totalPages: Math.max(1, Math.ceil(total / safeLimit)),
    totalWeight: Number(aggRows?.[0]?.totalWeight || 0),
    totalAmount: Number(aggRows?.[0]?.totalAmount || 0),
    courierPartners,
  };
};

export const getCourierExpenseByIdRepo = async (userId, id) => {
  await ensureCourierExpenseTable();
  const [rows, courierPartners] = await Promise.all([
    prisma.$queryRawUnsafe(
      `SELECT * FROM "CourierExpense" WHERE "id" = $1 AND "userId" = $2 LIMIT 1`,
      id,
      userId
    ),
    getCourierPartnerOptions(userId),
  ]);
  if (!Array.isArray(rows) || rows.length === 0) {
    const err = new Error("Courier expense record not found.");
    err.statusCode = 404;
    throw err;
  }
  return { record: rows[0], courierPartners };
};

export const createCourierExpenseRepo = async (userId, payload, preparedBy = null) => {
  await ensureCourierExpenseTable();
  const data = sanitizePayload(payload);
  const id = crypto.randomUUID();

  const rows = await prisma.$queryRawUnsafe(
    `INSERT INTO "CourierExpense" (
      "id", "userId", "date", "courierPartner", "orderNo", "invoiceNo",
      "trackingNo", "weight", "amount", "mode", "preparedBy", "createdAt", "updatedAt"
    ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'Manual', $10, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
    RETURNING *`,
    id,
    userId,
    data.date,
    data.courierPartner,
    data.orderNo,
    data.invoiceNo,
    data.trackingNo,
    data.weight,
    data.amount,
    preparedBy ? String(preparedBy) : null
  );
  return rows[0];
};

export const updateCourierExpenseRepo = async (userId, id, payload) => {
  await ensureCourierExpenseTable();
  const existing = await prisma.$queryRawUnsafe(
    `SELECT "id" FROM "CourierExpense" WHERE "id" = $1 AND "userId" = $2 LIMIT 1`,
    id,
    userId
  );
  if (!Array.isArray(existing) || existing.length === 0) {
    const err = new Error("Courier expense record not found.");
    err.statusCode = 404;
    throw err;
  }

  const data = sanitizePayload(payload);
  const rows = await prisma.$queryRawUnsafe(
    `UPDATE "CourierExpense"
     SET "date" = $3,
         "courierPartner" = $4,
         "orderNo" = $5,
         "invoiceNo" = $6,
         "trackingNo" = $7,
         "weight" = $8,
         "amount" = $9,
         "updatedAt" = CURRENT_TIMESTAMP
     WHERE "id" = $1 AND "userId" = $2
     RETURNING *`,
    id,
    userId,
    data.date,
    data.courierPartner,
    data.orderNo,
    data.invoiceNo,
    data.trackingNo,
    data.weight,
    data.amount
  );
  return rows[0];
};

export const deleteCourierExpenseRepo = async (userId, id) => {
  await ensureCourierExpenseTable();
  const rows = await prisma.$queryRawUnsafe(
    `DELETE FROM "CourierExpense" WHERE "id" = $1 AND "userId" = $2 RETURNING "id"`,
    id,
    userId
  );
  if (!Array.isArray(rows) || rows.length === 0) {
    const err = new Error("Courier expense record not found.");
    err.statusCode = 404;
    throw err;
  }
  return rows[0];
};

export const downloadSellerShippingOrdersRepo = async (userId, courierPartner = "") => {
  await ensureCourierExpenseTable();
  const cp = String(courierPartner || "").trim();

  const existing = cp
    ? await prisma.$queryRawUnsafe(
        `SELECT * FROM "CourierExpense"
         WHERE "userId" = $1 AND LOWER(TRIM("courierPartner")) = LOWER(TRIM($2))
         ORDER BY "date" DESC, "createdAt" DESC`,
        userId,
        cp
      )
    : await prisma.$queryRawUnsafe(
        `SELECT * FROM "CourierExpense" WHERE "userId" = $1 ORDER BY "date" DESC, "createdAt" DESC`,
        userId
      );

  const headers = [
    "OrderNo",
    "InvoiceNo",
    "BuyerName",
    "BuyerAddress",
    "City",
    "Pincode",
    "State",
    "TrackingNo",
    "Weight",
    "Amount",
  ];

  const dataRows = (Array.isArray(existing) ? existing : []).map((r) => [
    r.orderNo,
    r.invoiceNo || "",
    "",
    "",
    "",
    "",
    "",
    r.trackingNo || "",
    Number(r.weight || 0),
    Number(r.amount || 0),
  ]);

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet([headers, ...dataRows]);
  ws["!cols"] = [
    { wch: 20 },
    { wch: 16 },
    { wch: 20 },
    { wch: 28 },
    { wch: 14 },
    { wch: 12 },
    { wch: 14 },
    { wch: 20 },
    { wch: 12 },
    { wch: 12 },
  ];
  XLSX.utils.book_append_sheet(wb, ws, "CourierExpense");
  const buffer = XLSX.write(wb, { type: "buffer", bookType: "xlsx" });
  const slug = cp ? cp.replace(/[^a-zA-Z0-9_-]/g, "_") : "all";
  return {
    buffer,
    filename: `seller-shipping-orders-${slug}.xlsx`,
  };
};

export const uploadCourierExpenseSheetRepo = async (
  userId,
  courierPartner,
  fileBuffer,
  preparedBy = null
) => {
  await ensureCourierExpenseTable();
  const selectedPartner = String(courierPartner || "").trim();
  if (!selectedPartner) {
    const err = new Error("Please select a courier partner name.");
    err.statusCode = 400;
    throw err;
  }
  if (!fileBuffer) {
    const err = new Error("Please select an Excel or CSV file to upload.");
    err.statusCode = 400;
    throw err;
  }

  const wb = XLSX.read(fileBuffer, { type: "buffer" });
  const firstSheet = wb.SheetNames?.[0];
  if (!firstSheet) {
    const err = new Error("Uploaded file has no sheets.");
    err.statusCode = 400;
    throw err;
  }

  const rawRows = XLSX.utils.sheet_to_json(wb.Sheets[firstSheet], { defval: "" });
  if (!Array.isArray(rawRows) || rawRows.length === 0) {
    const err = new Error("Uploaded file is empty.");
    err.statusCode = 400;
    throw err;
  }

  const firstKeyMap = normalizeRowKeys(rawRows[0]);
  if (!firstKeyMap.has("orderno")) {
    const err = new Error('Invalid sheet format. Required column: "Order No".');
    err.statusCode = 400;
    throw err;
  }

  const items = [];
  let skipped = 0;
  const errors = [];

  for (let i = 0; i < rawRows.length; i++) {
    const rowNum = i + 2;
    const map = normalizeRowKeys(rawRows[i]);
    const orderNo = String(map.get("orderno") ?? "").trim();
    if (!orderNo) {
      skipped++;
      continue;
    }

    const rowPartner = String(map.get("courierpartner") ?? "").trim() || selectedPartner;
    const invoiceNo = String(map.get("invoiceno") ?? "").trim() || null;
    const trackingNo = String(map.get("trackingno") ?? "").trim() || null;
    const date = parseDateValue(map.get("date"));
    const rawWeight = Number(map.get("weight") ?? 0);
    const rawAmount = Number(map.get("amount") ?? 0);

    if (!Number.isFinite(rawWeight) || rawWeight < 0) {
      skipped++;
      errors.push(`Row ${rowNum}: Weight must be a valid non-negative number.`);
      continue;
    }
    if (!Number.isFinite(rawAmount) || rawAmount < 0) {
      skipped++;
      errors.push(`Row ${rowNum}: Amount must be a valid non-negative number.`);
      continue;
    }

    items.push({
      id: crypto.randomUUID(),
      date,
      courierPartner: rowPartner,
      orderNo,
      invoiceNo,
      trackingNo,
      weight: rawWeight,
      amount: rawAmount,
    });
  }

  if (items.length > 0) {
    await prisma.$executeRawUnsafe(
      `INSERT INTO "CourierExpense" (
        "id", "userId", "date", "courierPartner", "orderNo", "invoiceNo",
        "trackingNo", "weight", "amount", "mode", "preparedBy", "createdAt", "updatedAt"
      )
      SELECT
        t."id", $1, t."date", t."courierPartner", t."orderNo", NULLIF(t."invoiceNo", ''),
        NULLIF(t."trackingNo", ''), t."weight", t."amount", 'Sheet', $2, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
      FROM UNNEST(
        $3::text[],
        $4::timestamp[],
        $5::text[],
        $6::text[],
        $7::text[],
        $8::text[],
        $9::double precision[],
        $10::double precision[]
      ) AS t(
        "id",
        "date",
        "courierPartner",
        "orderNo",
        "invoiceNo",
        "trackingNo",
        "weight",
        "amount"
      )`,
      userId,
      preparedBy ? String(preparedBy) : null,
      items.map((x) => x.id),
      items.map((x) => x.date),
      items.map((x) => x.courierPartner),
      items.map((x) => x.orderNo),
      items.map((x) => x.invoiceNo || ""),
      items.map((x) => x.trackingNo || ""),
      items.map((x) => x.weight),
      items.map((x) => x.amount)
    );
  }

  return {
    totalRows: rawRows.length,
    processed: items.length,
    skipped,
    errors: errors.slice(0, 10),
  };
};
