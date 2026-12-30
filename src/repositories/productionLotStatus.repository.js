import prisma from "../config/prisma.js";

let tableEnsured = false;

async function ensureProductionLotStatusTable() {
  if (tableEnsured) return;
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "ProductionLotStatus" (
      "id" TEXT PRIMARY KEY,
      "userId" TEXT NOT NULL,
      "lotNo" TEXT NOT NULL,
      "productSku" TEXT NOT NULL DEFAULT '',
      "imageUrl" TEXT NOT NULL DEFAULT '',
      "targetQty" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "completedQty" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "shortQty" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "startDate" TEXT NOT NULL DEFAULT '',
      "expCompletionDate" TEXT NOT NULL DEFAULT '',
      "repairingJson" TEXT NOT NULL DEFAULT '{}',
      "stagesJson" TEXT NOT NULL DEFAULT '[]',
      "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
  `);
  await prisma.$executeRawUnsafe(`
    CREATE UNIQUE INDEX IF NOT EXISTS "ProductionLotStatus_userId_lotNo_key"
    ON "ProductionLotStatus" ("userId", "lotNo");
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "idx_production_lot_status_user_id"
    ON "ProductionLotStatus" ("userId");
  `);
  tableEnsured = true;
}

async function safeQuery(sql, params = []) {
  try {
    const rows = await prisma.$queryRawUnsafe(sql, ...params);
    return Array.isArray(rows) ? rows : [];
  } catch {
    return [];
  }
}

function parseJson(raw, fallback) {
  if (raw && typeof raw === "object") return raw;
  if (typeof raw !== "string" || !raw.trim()) return fallback;
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function statusBadgeFor(issued, completed, target) {
  if (issued <= 0 && completed <= 0) return "Pending";
  if (target > 0 && issued >= target) return "Fully Issued";
  if (completed >= issued && issued > 0) return "Completed";
  return "Partial";
}

export const getProductionLotListRepo = async (userId) => {
  await ensureProductionLotStatusTable();

  await prisma.$executeRawUnsafe(
    `INSERT INTO "ProductionLotStatus" (
       "id", "userId", "lotNo", "productSku", "imageUrl",
       "targetQty", "startDate", "expCompletionDate", "updatedAt"
     )
     SELECT
       md5($1 || ':' || pt."lotNo"),
       $1,
       pt."lotNo",
       COALESCE(pt."productSku", ''),
       COALESCE(pt."imageUrl", ''),
       COALESCE(pt."totalQty", 0),
       COALESCE(TO_CHAR(pt."startDate", 'YYYY-MM-DD'), ''),
       COALESCE(TO_CHAR(pt."expCompletionDate", 'YYYY-MM-DD'), ''),
       CURRENT_TIMESTAMP
     FROM "ProductionTarget" pt
     WHERE pt."userId" = $1 AND COALESCE(pt."lotNo", '') <> ''
     ON CONFLICT ("userId", "lotNo")
     DO UPDATE SET
       "productSku" = EXCLUDED."productSku",
       "imageUrl" = CASE WHEN EXCLUDED."imageUrl" <> '' THEN EXCLUDED."imageUrl" ELSE "ProductionLotStatus"."imageUrl" END,
       "targetQty" = EXCLUDED."targetQty",
       "startDate" = EXCLUDED."startDate",
       "expCompletionDate" = EXCLUDED."expCompletionDate",
       "updatedAt" = CURRENT_TIMESTAMP`,
    userId
  );

  const rows = await safeQuery(
    `SELECT "lotNo", "productSku", "targetQty"
     FROM "ProductionLotStatus"
     WHERE "userId" = $1
     ORDER BY "lotNo" ASC`,
    [userId]
  );

  return {
    lots: rows.map((r) => ({
      lotNo: r.lotNo,
      productSku: r.productSku || "",
      targetQty: Number(r.targetQty || 0),
    })),
  };
};

export const getProductionLotDetailRepo = async (userId, lotNo) => {
  await ensureProductionLotStatusTable();
  const cleanLot = String(lotNo || "").trim();
  if (!cleanLot) {
    const err = new Error("Lot No is required.");
    err.statusCode = 400;
    throw err;
  }

  const [
    ptRows,
    coRows,
    crRows,
    siRows,
    srRows,
    pfiRows,
    pfrRows,
    fbiRows,
    fpiRows,
    frRows,
    riRows,
    rrRows,
  ] = await Promise.all([
    safeQuery(
      `SELECT "lotNo", "productSku", "imageUrl", "totalQty", "startDate", "expCompletionDate"
       FROM "ProductionTarget" WHERE "userId" = $1 AND "lotNo" = $2 LIMIT 1`,
      [userId, cleanLot]
    ),
    safeQuery(
      `SELECT COALESCE(SUM("orderQty"), 0) AS "issued", COALESCE(SUM("cutQty"), 0) AS "cutQty"
       FROM "CuttingOrder" WHERE "userId" = $1 AND "lotNo" = $2`,
      [userId, cleanLot]
    ),
    safeQuery(
      `SELECT COALESCE(SUM("returnQty"), 0) AS "completed"
       FROM "CuttingReturn" WHERE "userId" = $1 AND "lotNo" = $2`,
      [userId, cleanLot]
    ),
    safeQuery(
      `SELECT COALESCE(SUM("qty"), 0) AS "issued"
       FROM "StitchingIssue" WHERE "userId" = $1 AND "lotNo" = $2`,
      [userId, cleanLot]
    ),
    safeQuery(
      `SELECT COALESCE(SUM("returnQty"), 0) AS "completed", COALESCE(SUM("shortQty"), 0) AS "short"
       FROM "StitchingReturn" WHERE "userId" = $1 AND "lotNo" = $2`,
      [userId, cleanLot]
    ),
    safeQuery(
      `SELECT COALESCE(NULLIF(TRIM("processName"), ''), 'Pre Finishing') AS "processName",
              COALESCE(SUM("qty"), 0) AS "issued"
       FROM "PreFinishingIssue"
       WHERE "userId" = $1 AND "lotNo" = $2
       GROUP BY COALESCE(NULLIF(TRIM("processName"), ''), 'Pre Finishing')`,
      [userId, cleanLot]
    ),
    safeQuery(
      `SELECT COALESCE(NULLIF(TRIM("processName"), ''), 'Pre Finishing') AS "processName",
              COALESCE(SUM("returnQty"), 0) AS "completed",
              COALESCE(SUM("shortQty"), 0) AS "short"
       FROM "PreFinishingReturn"
       WHERE "userId" = $1 AND "lotNo" = $2
       GROUP BY COALESCE(NULLIF(TRIM("processName"), ''), 'Pre Finishing')`,
      [userId, cleanLot]
    ),
    safeQuery(
      `SELECT COALESCE(SUM("qty"), 0) AS "issued"
       FROM "FinishingBundleIssue" WHERE "userId" = $1 AND "lotNo" = $2`,
      [userId, cleanLot]
    ),
    safeQuery(
      `SELECT COALESCE(SUM("qty"), 0) AS "issued"
       FROM "FinishingPcsIssue" WHERE "userId" = $1 AND "lotNo" = $2`,
      [userId, cleanLot]
    ),
    safeQuery(
      `SELECT COALESCE(SUM("returnQty"), 0) AS "completed",
              COALESCE(SUM("shortQty"), 0) AS "short",
              COALESCE(SUM("stockInQty"), 0) AS "stockQty"
       FROM "FinishingReturn" WHERE "userId" = $1 AND "lotNo" = $2`,
      [userId, cleanLot]
    ),
    safeQuery(
      `SELECT COALESCE(SUM("issueQty"), 0) AS "issued",
              COALESCE(SUM("receivedQty"), 0) AS "done",
              COALESCE(SUM("pendingQty"), 0) AS "pending",
              COALESCE(SUM("shortQty"), 0) AS "short"
       FROM "RepairingIssue" WHERE "userId" = $1 AND "lotNo" = $2`,
      [userId, cleanLot]
    ),
    safeQuery(
      `SELECT COALESCE(SUM("totalReturnQty"), 0) AS "done",
              COALESCE(SUM("totalShortQty"), 0) AS "short"
       FROM "RepairingReturn" WHERE "userId" = $1 AND "lotNo" = $2`,
      [userId, cleanLot]
    ),
  ]);

  const pt = ptRows[0] || {};
  const targetQty = Number(pt.totalQty || 0);
  let imageUrl = pt.imageUrl || "";
  if (!imageUrl && pt.productSku) {
    const imgRows = await safeQuery(
      `SELECT pv."imageUrl", pv."imgfileurl"
       FROM "ProductVariant" pv
       WHERE pv."userId" = $1 AND LOWER(pv."variantSku") = LOWER($2)
       LIMIT 1`,
      [userId, pt.productSku]
    );
    imageUrl = imgRows[0]?.imageUrl || imgRows[0]?.imgfileurl || "";
  }

  // 1. CUTTING
  const cutIssued = Number(coRows[0]?.issued || 0) || targetQty;
  const cutCompleted = Number(crRows[0]?.completed || 0) || Number(coRows[0]?.cutQty || 0);
  const cutShort = Math.max(0, 0);
  const cutPending = Math.max(0, cutIssued - cutCompleted - cutShort);

  // 2. STITCHING
  const stIssued = Number(siRows[0]?.issued || 0);
  const stCompleted = Number(srRows[0]?.completed || 0);
  const stShort = Number(srRows[0]?.short || 0);
  const stPending = Math.max(0, stIssued - stCompleted - stShort);

  // 3. PRE FINISHING (grouped by processName)
  const pfMap = new Map();
  for (const r of pfiRows) {
    pfMap.set(r.processName, {
      name: r.processName,
      issued: Number(r.issued || 0),
      completed: 0,
      short: 0,
    });
  }
  for (const r of pfrRows) {
    const cur = pfMap.get(r.processName) || {
      name: r.processName,
      issued: 0,
      completed: 0,
      short: 0,
    };
    cur.completed = Number(r.completed || 0);
    cur.short = Number(r.short || 0);
    pfMap.set(r.processName, cur);
  }
  const pfProcesses = Array.from(pfMap.values()).map((p) => {
    const pending = Math.max(0, p.issued - p.completed - p.short);
    return {
      name: p.name,
      issued: p.issued,
      completed: p.completed,
      short: p.short,
      pending,
      status: statusBadgeFor(p.issued, p.completed, targetQty),
    };
  });
  if (pfProcesses.length === 0) {
    pfProcesses.push({
      name: "Pre Finishing",
      issued: 0,
      completed: 0,
      short: 0,
      pending: 0,
      status: "Pending",
    });
  }

  // 4. FINISHING
  const finIssued = Number(fbiRows[0]?.issued || 0) + Number(fpiRows[0]?.issued || 0);
  const finCompleted = Number(frRows[0]?.completed || 0);
  const finShort = Number(frRows[0]?.short || 0);
  const finPending = Math.max(0, finIssued - finCompleted - finShort);
  const finStockQty = Number(frRows[0]?.stockQty || 0);

  const stages = [
    {
      stageKey: "CUTTING",
      stageLabel: "CUTTING",
      processes: [
        {
          name: "Cutting",
          issued: cutIssued,
          completed: cutCompleted,
          short: cutShort,
          pending: cutPending,
          status: statusBadgeFor(cutIssued, cutCompleted, targetQty),
        },
      ],
    },
    {
      stageKey: "STITCHING",
      stageLabel: "STITCHING",
      processes: [
        {
          name: "Stitching",
          issued: stIssued,
          completed: stCompleted,
          short: stShort,
          pending: stPending,
          status: statusBadgeFor(stIssued, stCompleted, targetQty),
        },
      ],
    },
    {
      stageKey: "PRE_FINISHING",
      stageLabel: "PRE FINISHING",
      processes: pfProcesses,
    },
    {
      stageKey: "FINISHING",
      stageLabel: "FINISHING",
      processes: [
        {
          name: "Finishing",
          issued: finIssued,
          completed: finCompleted,
          short: finShort,
          pending: finPending,
          stockQty: finStockQty,
          status: finStockQty > 0 ? `Stock: ${finStockQty}` : statusBadgeFor(finIssued, finCompleted, targetQty),
        },
      ],
    },
  ];

  const repIssued = Number(riRows[0]?.issued || 0);
  const repDone = Number(rrRows[0]?.done || 0) || Number(riRows[0]?.done || 0);
  const repShort = Number(rrRows[0]?.short || 0) || Number(riRows[0]?.short || 0);
  const repPending = Math.max(0, repIssued - repDone - repShort);
  const repairing = {
    issue: repIssued,
    done: repDone,
    pending: repPending,
    short: repShort,
  };

  const completedQty = finCompleted > 0 ? finCompleted : cutCompleted;
  const totalShort = cutShort + stShort + pfProcesses.reduce((s, p) => s + p.short, 0) + finShort;
  const startDate = pt.startDate ? new Date(pt.startDate).toISOString().slice(0, 10) : "";
  const expCompletionDate = pt.expCompletionDate
    ? new Date(pt.expCompletionDate).toISOString().slice(0, 10)
    : "";

  await prisma.$executeRawUnsafe(
    `INSERT INTO "ProductionLotStatus" (
       "id", "userId", "lotNo", "productSku", "imageUrl",
       "targetQty", "completedQty", "shortQty", "startDate", "expCompletionDate",
       "repairingJson", "stagesJson", "updatedAt"
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, CURRENT_TIMESTAMP)
     ON CONFLICT ("userId", "lotNo")
     DO UPDATE SET
       "productSku" = EXCLUDED."productSku",
       "imageUrl" = EXCLUDED."imageUrl",
       "targetQty" = EXCLUDED."targetQty",
       "completedQty" = EXCLUDED."completedQty",
       "shortQty" = EXCLUDED."shortQty",
       "startDate" = EXCLUDED."startDate",
       "expCompletionDate" = EXCLUDED."expCompletionDate",
       "repairingJson" = EXCLUDED."repairingJson",
       "stagesJson" = EXCLUDED."stagesJson",
       "updatedAt" = CURRENT_TIMESTAMP`,
    `${userId}:${cleanLot}`,
    userId,
    cleanLot,
    pt.productSku || "",
    imageUrl,
    targetQty,
    completedQty,
    totalShort,
    startDate,
    expCompletionDate,
    JSON.stringify(repairing),
    JSON.stringify(stages)
  );

  const saved = await safeQuery(
    `SELECT * FROM "ProductionLotStatus" WHERE "userId" = $1 AND "lotNo" = $2 LIMIT 1`,
    [userId, cleanLot]
  );
  const row = saved[0] || {};
  return {
    lotNo: row.lotNo || cleanLot,
    productSku: row.productSku || pt.productSku || "",
    imageUrl: row.imageUrl || imageUrl,
    targetQty: Number(row.targetQty || targetQty),
    completedQty: Number(row.completedQty || completedQty),
    shortQty: Number(row.shortQty || totalShort),
    startDate: row.startDate || startDate,
    expCompletionDate: row.expCompletionDate || expCompletionDate,
    repairing: parseJson(row.repairingJson, repairing),
    stages: parseJson(row.stagesJson, stages),
  };
};
