import { randomUUID } from "crypto";
import prisma from "../config/prisma.js";

let tableEnsured = false;

async function ensurePreJobWorkOrderTable() {
  if (tableEnsured) return;
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "PreJobWorkOrder" (
      "id" TEXT PRIMARY KEY,
      "userId" TEXT NOT NULL,
      "orderNo" TEXT NOT NULL,
      "orderDate" TEXT NOT NULL,
      "expRequiredDate" TEXT NOT NULL DEFAULT '',
      "processName" TEXT NOT NULL DEFAULT '',
      "partyId" TEXT NOT NULL DEFAULT '',
      "partyName" TEXT NOT NULL DEFAULT '',
      "partyMobile" TEXT NOT NULL DEFAULT '',
      "partyAddress" TEXT NOT NULL DEFAULT '',
      "partyGst" TEXT NOT NULL DEFAULT '',
      "preparedBy" TEXT NOT NULL DEFAULT '',
      "remarks" TEXT NOT NULL DEFAULT '',
      "status" TEXT NOT NULL DEFAULT 'Pending',
      "totalRequiredQty" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "totalOrderQty" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "totalReturnQty" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "totalShortQty" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "itemsJson" TEXT NOT NULL DEFAULT '[]',
      "consumptionJson" TEXT NOT NULL DEFAULT '[]',
      "estimateJson" TEXT NOT NULL DEFAULT '[]',
      "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "idx_pre_job_work_order_user_id"
    ON "PreJobWorkOrder" ("userId");
  `);
  tableEnsured = true;
}

async function safeQuery(sql, params = []) {
  try {
    return await prisma.$queryRawUnsafe(sql, ...params);
  } catch {
    return [];
  }
}

function getFiscalYearLabel() {
  const now = new Date();
  const month = now.getMonth() + 1;
  const year = now.getFullYear();
  const startYear = month >= 4 ? year : year - 1;
  return `${startYear}-${startYear + 1}`;
}

function parseJsonArray(raw) {
  if (Array.isArray(raw)) return raw;
  if (typeof raw !== "string" || !raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function mapRow(row) {
  return {
    id: row.id,
    userId: row.userId,
    orderNo: row.orderNo,
    orderDate: row.orderDate,
    expRequiredDate: row.expRequiredDate || "",
    processName: row.processName || "",
    partyId: row.partyId || "",
    partyName: row.partyName || "",
    partyMobile: row.partyMobile || "",
    partyAddress: row.partyAddress || "",
    partyGst: row.partyGst || "",
    preparedBy: row.preparedBy || "",
    remarks: row.remarks || "",
    status: row.status || "Pending",
    totalRequiredQty: Number(row.totalRequiredQty || 0),
    totalOrderQty: Number(row.totalOrderQty || 0),
    totalReturnQty: Number(row.totalReturnQty || 0),
    totalShortQty: Number(row.totalShortQty || 0),
    items: parseJsonArray(row.itemsJson),
    consumptions: parseJsonArray(row.consumptionJson),
    estimates: parseJsonArray(row.estimateJson),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export const getPreJobWorkOrdersRepo = async (userId) => {
  await ensurePreJobWorkOrderTable();

  const rows = await safeQuery(
    `SELECT * FROM "PreJobWorkOrder" WHERE "userId" = $1 ORDER BY "createdAt" DESC`,
    [userId]
  );

  const orders = (rows || []).map(mapRow);

  const fy = getFiscalYearLabel();
  let maxSeq = 0;
  for (const o of orders) {
    const match = String(o.orderNo || "").match(/\/(\d+)$/);
    if (match) {
      const n = Number(match[1]);
      if (Number.isFinite(n) && n > maxSeq) maxSeq = n;
    }
  }
  const nextOrderNo = `PJWO/${fy}/${maxSeq + 1}`;

  let materials = [];
  try {
    const rawMaterials = await prisma.material.findMany({
      where: { userId },
      select: {
        id: true,
        materialName: true,
        masterSku: true,
        sku: true,
        colors: true,
        unit: true,
        openingStock: true,
        width: true,
        gsm: true,
        variants: {
          select: {
            id: true,
            variantSku: true,
            attributes: {
              select: {
                attributeValue: true,
                materialAttribute: { select: { attributeName: true } },
              },
            },
          },
        },
      },
      orderBy: { materialName: "asc" },
    });

    for (const mat of rawMaterials || []) {
      const baseName = String(
        mat.materialName || mat.masterSku || mat.sku || ""
      ).trim();
      const defaultColor =
        Array.isArray(mat.colors) && mat.colors.length > 0
          ? String(mat.colors[0] || "").trim()
          : "";
      const unit = String(mat.unit || "").trim() || "Kg";
      const stock = Number(mat.openingStock || 0);
      const width = String(mat.width ?? 0);
      const gsm = String(mat.gsm ?? 0);

      if (Array.isArray(mat.variants) && mat.variants.length > 0) {
        for (const v of mat.variants) {
          const colorAttr = (v.attributes || []).find((a) =>
            String(a?.materialAttribute?.attributeName || "")
              .toLowerCase()
              .includes("color")
          );
          const variantSku = String(v.variantSku || "").trim();
          const color =
            String(colorAttr?.attributeValue || "").trim() || defaultColor;
          const sku = variantSku || (color ? `${baseName}-${color}` : baseName);
          if (!sku) continue;
          materials.push({
            id: `${mat.id}__${v.id}`,
            materialId: mat.id,
            variantId: v.id,
            name: baseName,
            sku,
            color,
            unit,
            lotNo: "-",
            realStock: stock,
            availableStock: stock,
            width,
            gsm,
            consumptions: [],
          });
        }
      } else if (baseName) {
        const sku = defaultColor ? `${baseName}-${defaultColor}` : baseName;
        materials.push({
          id: mat.id,
          materialId: mat.id,
          variantId: "",
          name: baseName,
          sku,
          color: defaultColor,
          unit,
          lotNo: "-",
          realStock: stock,
          availableStock: stock,
          width,
          gsm,
          consumptions: [],
        });
      }
    }
  } catch {
    materials = [];
  }

  let parties = [];
  try {
    parties = await prisma.party.findMany({
      where: { userId },
      select: {
        id: true,
        partyName: true,
        phone: true,
        gstin: true,
        addressLine1: true,
        addressLine2: true,
        city: true,
        state: true,
      },
      orderBy: { partyName: "asc" },
    });
  } catch {
    parties = await safeQuery(
      `SELECT id, "partyName", phone, gstin, "addressLine1", "addressLine2", city, state FROM "Party" WHERE "userId" = $1 ORDER BY "partyName" ASC`,
      [userId]
    );
  }

  let preparedBy = "TOPLOT CK";
  try {
    const users = await safeQuery(
      `SELECT "fullName", username, email FROM "User" WHERE id = $1 LIMIT 1`,
      [userId]
    );
    if (users && users[0]) {
      preparedBy =
        users[0].fullName || users[0].username || users[0].email || preparedBy;
    }
  } catch {
    // keep default
  }

  return {
    orders,
    nextOrderNo,
    materials,
    parties,
    preparedBy,
  };
};

export const createPreJobWorkOrderRepo = async (userId, payload) => {
  await ensurePreJobWorkOrderTable();

  const id = randomUUID();
  const fy = getFiscalYearLabel();

  const existing = await safeQuery(
    `SELECT "orderNo" FROM "PreJobWorkOrder" WHERE "userId" = $1`,
    [userId]
  );
  let maxSeq = 0;
  for (const row of existing || []) {
    const match = String(row.orderNo || "").match(/\/(\d+)$/);
    if (match) {
      const n = Number(match[1]);
      if (Number.isFinite(n) && n > maxSeq) maxSeq = n;
    }
  }

  const orderNo = String(payload.orderNo || "").trim() || `PJWO/${fy}/${maxSeq + 1}`;
  const orderDate = String(payload.orderDate || "").trim();
  const expRequiredDate = String(payload.expRequiredDate || "").trim();
  const processName = String(payload.processName || "").trim();
  const partyId = String(payload.partyId || "").trim();
  const partyName = String(payload.partyName || "").trim();
  const partyMobile = String(payload.partyMobile || "").trim();
  const partyAddress = String(payload.partyAddress || "").trim();
  const partyGst = String(payload.partyGst || "").trim();
  const preparedBy = String(payload.preparedBy || "").trim();
  const remarks = String(payload.remarks || "").trim();
  const status = String(payload.status || "Pending").trim() || "Pending";

  const items = Array.isArray(payload.items) ? payload.items : [];
  const consumptions = Array.isArray(payload.consumptions) ? payload.consumptions : [];
  const estimates = Array.isArray(payload.estimates) ? payload.estimates : [];

  const totalRequiredQty = items.reduce((s, r) => s + Number(r.requiredQty || 0), 0);
  const totalOrderQty = items.reduce((s, r) => s + Number(r.orderQty || 0), 0);
  const totalReturnQty = Number(payload.totalReturnQty || 0);
  const totalShortQty = Number(payload.totalShortQty || 0);

  await prisma.$executeRawUnsafe(
    `INSERT INTO "PreJobWorkOrder" (
      "id", "userId", "orderNo", "orderDate", "expRequiredDate", "processName",
      "partyId", "partyName", "partyMobile", "partyAddress", "partyGst",
      "preparedBy", "remarks", "status",
      "totalRequiredQty", "totalOrderQty", "totalReturnQty", "totalShortQty",
      "itemsJson", "consumptionJson", "estimateJson"
    ) VALUES (
      $1, $2, $3, $4, $5, $6,
      $7, $8, $9, $10, $11,
      $12, $13, $14,
      $15, $16, $17, $18,
      $19, $20, $21
    )`,
    id,
    userId,
    orderNo,
    orderDate,
    expRequiredDate,
    processName,
    partyId,
    partyName,
    partyMobile,
    partyAddress,
    partyGst,
    preparedBy,
    remarks,
    status,
    totalRequiredQty,
    totalOrderQty,
    totalReturnQty,
    totalShortQty,
    JSON.stringify(items),
    JSON.stringify(consumptions),
    JSON.stringify(estimates)
  );

  const created = await safeQuery(
    `SELECT * FROM "PreJobWorkOrder" WHERE "id" = $1 AND "userId" = $2`,
    [id, userId]
  );
  return created && created[0] ? mapRow(created[0]) : { id, orderNo };
};

export const updatePreJobWorkOrderRepo = async (userId, id, payload) => {
  await ensurePreJobWorkOrderTable();

  const items = Array.isArray(payload.items) ? payload.items : [];
  const consumptions = Array.isArray(payload.consumptions) ? payload.consumptions : [];
  const estimates = Array.isArray(payload.estimates) ? payload.estimates : [];

  const totalRequiredQty = items.reduce((s, r) => s + Number(r.requiredQty || 0), 0);
  const totalOrderQty = items.reduce((s, r) => s + Number(r.orderQty || 0), 0);

  await prisma.$executeRawUnsafe(
    `UPDATE "PreJobWorkOrder" SET
      "orderDate" = $3,
      "expRequiredDate" = $4,
      "processName" = $5,
      "partyId" = $6,
      "partyName" = $7,
      "partyMobile" = $8,
      "partyAddress" = $9,
      "partyGst" = $10,
      "preparedBy" = $11,
      "remarks" = $12,
      "status" = $13,
      "totalRequiredQty" = $14,
      "totalOrderQty" = $15,
      "itemsJson" = $16,
      "consumptionJson" = $17,
      "estimateJson" = $18,
      "updatedAt" = CURRENT_TIMESTAMP
    WHERE "id" = $1 AND "userId" = $2`,
    id,
    userId,
    String(payload.orderDate || "").trim(),
    String(payload.expRequiredDate || "").trim(),
    String(payload.processName || "").trim(),
    String(payload.partyId || "").trim(),
    String(payload.partyName || "").trim(),
    String(payload.partyMobile || "").trim(),
    String(payload.partyAddress || "").trim(),
    String(payload.partyGst || "").trim(),
    String(payload.preparedBy || "").trim(),
    String(payload.remarks || "").trim(),
    String(payload.status || "Pending").trim() || "Pending",
    totalRequiredQty,
    totalOrderQty,
    JSON.stringify(items),
    JSON.stringify(consumptions),
    JSON.stringify(estimates)
  );

  const updated = await safeQuery(
    `SELECT * FROM "PreJobWorkOrder" WHERE "id" = $1 AND "userId" = $2`,
    [id, userId]
  );
  return updated && updated[0] ? mapRow(updated[0]) : { id };
};

export const deletePreJobWorkOrderRepo = async (userId, id) => {
  await ensurePreJobWorkOrderTable();
  await prisma.$executeRawUnsafe(
    `DELETE FROM "PreJobWorkOrder" WHERE "id" = $1 AND "userId" = $2`,
    id,
    userId
  );
  return { id, deleted: true };
};
