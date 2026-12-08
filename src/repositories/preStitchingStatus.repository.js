import crypto from "crypto";
import prisma from "../config/prisma.js";

let tableEnsured = false;

const ALLOWED_STATUSES = new Set(["Open", "Partially Completed", "Completed", "Closed"]);

export async function ensurePreStitchingLotStatusTable() {
  if (tableEnsured) return;
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "PreStitchingLotStatus" (
      "id" TEXT NOT NULL,
      "userId" TEXT NOT NULL,
      "lotNo" TEXT NOT NULL,
      "productSku" TEXT NOT NULL DEFAULT '',
      "imageUrl" TEXT,
      "partyId" TEXT,
      "partyName" TEXT NOT NULL DEFAULT '',
      "worksiteType" TEXT NOT NULL DEFAULT 'In House',
      "processName" TEXT NOT NULL DEFAULT '',
      "status" TEXT NOT NULL DEFAULT 'Open',
      "hasIssue" BOOLEAN NOT NULL DEFAULT false,
      "hasReturn" BOOLEAN NOT NULL DEFAULT false,
      "issueDate" TIMESTAMP(3),
      "lastReturnDate" TIMESTAMP(3),
      "issueQty" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "returnedQty" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "shortQty" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "pendingQty" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "readyForStitching" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "issuedInStitching" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "PreStitchingLotStatus_pkey" PRIMARY KEY ("id")
    )
  `);
  await prisma.$executeRawUnsafe(`
    CREATE UNIQUE INDEX IF NOT EXISTS "PreStitchingLotStatus_userId_lotNo_key"
    ON "PreStitchingLotStatus"("userId", "lotNo")
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "PreStitchingLotStatus_userId_idx"
    ON "PreStitchingLotStatus"("userId")
  `);
  tableEnsured = true;
}

const safeQuery = async (sql, ...params) => {
  try {
    return await prisma.$queryRawUnsafe(sql, ...params);
  } catch {
    return [];
  }
};

const splitCsv = (val) =>
  String(val || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

const extractLotEntries = (record) => {
  if (Array.isArray(record.lots) && record.lots.length > 0) {
    return record.lots
      .map((l) => ({
        lotNo: String(l?.lotNo || "").trim(),
        productSku: String(l?.productSku || "").trim(),
        partyName: String(l?.partyName || "").trim(),
        qty: Number(l?.qty ?? l?.issueQty ?? l?.pcs ?? 0),
        returnQty: Number(l?.returnQty ?? l?.qty ?? 0),
        shortQty: Number(l?.shortQty ?? 0),
      }))
      .filter((l) => l.lotNo);
  }
  const lotNos = splitCsv(record.lotNo);
  const skus = splitCsv(record.productSku);
  return lotNos.map((ln, idx) => ({
    lotNo: ln,
    productSku: skus[idx] || skus[0] || "",
    partyName: "",
    qty: 0,
    returnQty: 0,
    shortQty: 0,
  }));
};

export async function syncAndGetPreStitchingStatusRepo(userId) {
  await ensurePreStitchingLotStatusTable();

  const [targets, issues, returns] = await Promise.all([
    safeQuery(
      `SELECT "lotNo", "productSku", "imageUrl", "partyName", "startDate", "createdAt"
       FROM "ProductionTarget" WHERE "userId" = $1`,
      userId
    ),
    safeQuery(
      `SELECT "id", "issueDate", "worksiteType", "processName", "lotNo", "productSku",
              "partyId", "partyName", "lots", "bundles", "qty", "status", "createdAt"
       FROM "PreStitchingIssue" WHERE "userId" = $1 ORDER BY "createdAt" ASC`,
      userId
    ),
    safeQuery(
      `SELECT "id", "returnDate", "worksiteType", "processName", "lotNo", "productSku",
              "partyId", "partyName", "lots", "bundles", "returnQty", "shortQty", "status", "createdAt"
       FROM "PreStitchingReturn" WHERE "userId" = $1 ORDER BY "createdAt" ASC`,
      userId
    ),
  ]);

  const targetByLot = new Map();
  for (const t of targets) {
    const ln = String(t.lotNo || "").trim();
    if (!ln || targetByLot.has(ln)) continue;
    targetByLot.set(ln, t);
  }

  const map = new Map();
  const ensureLot = (lotNo) => {
    if (!map.has(lotNo)) {
      const tgt = targetByLot.get(lotNo);
      map.set(lotNo, {
        lotNo,
        productSku: String(tgt?.productSku || "").trim(),
        imageUrl: tgt?.imageUrl || null,
        partyId: null,
        partyName: String(tgt?.partyName || "").trim(),
        worksiteType: "In House",
        processName: "",
        status: "Open",
        hasIssue: false,
        hasReturn: false,
        issueDate: tgt?.startDate || tgt?.createdAt || null,
        lastReturnDate: null,
        issueQty: 0,
        returnedQty: 0,
        shortQty: 0,
        issuedInStitching: 0,
        _hasExplicitIssueDate: false,
      });
    }
    return map.get(lotNo);
  };

  for (const iss of issues) {
    const lotList = extractLotEntries(iss);
    if (lotList.length === 0) continue;

    const bundles = Array.isArray(iss.bundles) ? iss.bundles : [];
    const totalExplicitLotQty = lotList.reduce((acc, l) => acc + (l.qty > 0 ? l.qty : 0), 0);

    for (const l of lotList) {
      const entry = ensureLot(l.lotNo);
      entry.hasIssue = true;
      if (l.productSku) entry.productSku = l.productSku;
      if (iss.partyId) entry.partyId = iss.partyId;
      if (iss.partyName) entry.partyName = String(iss.partyName).trim();
      else if (l.partyName && !entry.partyName) entry.partyName = l.partyName;
      if (iss.worksiteType) entry.worksiteType = String(iss.worksiteType).trim();
      if (iss.processName) entry.processName = String(iss.processName).trim();
      if (iss.status && ALLOWED_STATUSES.has(String(iss.status).trim())) {
        entry.status = String(iss.status).trim();
      }

      const iDate = iss.issueDate || iss.createdAt;
      if (iDate) {
        if (
          !entry._hasExplicitIssueDate ||
          !entry.issueDate ||
          new Date(iDate) < new Date(entry.issueDate)
        ) {
          entry.issueDate = iDate;
          entry._hasExplicitIssueDate = true;
        }
      }

      let lotQty = 0;
      if (totalExplicitLotQty > 0) {
        lotQty = l.qty;
      } else {
        const bundleQtyForLot = bundles
          .filter((b) => String(b?.lotNo || "").trim() === l.lotNo)
          .reduce((acc, b) => acc + Number(b?.qty ?? b?.pcs ?? 0), 0);
        if (bundleQtyForLot > 0) {
          lotQty = bundleQtyForLot;
        } else {
          lotQty = Number(iss.qty || 0) / lotList.length;
        }
      }
      entry.issueQty += lotQty;
    }
  }

  for (const ret of returns) {
    const lotList = extractLotEntries(ret);
    if (lotList.length === 0) continue;

    const bundles = Array.isArray(ret.bundles) ? ret.bundles : [];
    const totalExplicitRet = lotList.reduce((acc, l) => acc + (l.returnQty > 0 ? l.returnQty : 0), 0);
    const totalExplicitShort = lotList.reduce((acc, l) => acc + (l.shortQty > 0 ? l.shortQty : 0), 0);

    for (const l of lotList) {
      const entry = ensureLot(l.lotNo);
      entry.hasReturn = true;
      if (l.productSku && !entry.productSku) entry.productSku = l.productSku;
      if (ret.partyId && !entry.partyId) entry.partyId = ret.partyId;
      if (ret.partyName && !entry.partyName) entry.partyName = String(ret.partyName).trim();
      if (ret.worksiteType && !entry.worksiteType) entry.worksiteType = String(ret.worksiteType).trim();
      if (ret.processName && !entry.processName) entry.processName = String(ret.processName).trim();
      if (ret.status && ALLOWED_STATUSES.has(String(ret.status).trim())) {
        entry.status = String(ret.status).trim();
      }

      const rDate = ret.returnDate || ret.createdAt;
      if (rDate) {
        if (!entry.lastReturnDate || new Date(rDate) > new Date(entry.lastReturnDate)) {
          entry.lastReturnDate = rDate;
        }
      }

      let lotRetQty = 0;
      if (totalExplicitRet > 0) {
        lotRetQty = l.returnQty;
      } else {
        const bundleRetForLot = bundles
          .filter((b) => String(b?.lotNo || "").trim() === l.lotNo)
          .reduce((acc, b) => acc + Number(b?.returnQty ?? b?.qty ?? b?.pcs ?? 0), 0);
        if (bundleRetForLot > 0) {
          lotRetQty = bundleRetForLot;
        } else {
          lotRetQty = Number(ret.returnQty || 0) / lotList.length;
        }
      }

      let lotShortQty = 0;
      if (totalExplicitShort > 0) {
        lotShortQty = l.shortQty;
      } else {
        const bundleShortForLot = bundles
          .filter((b) => String(b?.lotNo || "").trim() === l.lotNo)
          .reduce((acc, b) => acc + Number(b?.shortQty ?? 0), 0);
        if (bundleShortForLot > 0) {
          lotShortQty = bundleShortForLot;
        } else {
          lotShortQty = Number(ret.shortQty || 0) / lotList.length;
        }
      }

      entry.returnedQty += lotRetQty;
      entry.shortQty += lotShortQty;
    }
  }

  const activeLots = Array.from(map.values());
  const activeLotNos = activeLots.map((e) => e.lotNo);

  if (activeLotNos.length === 0) {
    await prisma.$executeRawUnsafe(
      `DELETE FROM "PreStitchingLotStatus" WHERE "userId" = $1`,
      userId
    );
  } else {
    await prisma.$executeRawUnsafe(
      `DELETE FROM "PreStitchingLotStatus" WHERE "userId" = $1 AND NOT ("lotNo" = ANY($2::text[]))`,
      userId,
      activeLotNos
    );
  }

  for (const e of activeLots) {
    const issueQty = Number(e.issueQty.toFixed(2));
    const returnedQty = Number(e.returnedQty.toFixed(2));
    const shortQty = Number(e.shortQty.toFixed(2));
    const pendingQty = Math.max(0, Number((issueQty - returnedQty - shortQty).toFixed(2)));
    const issuedInStitching = Number(e.issuedInStitching.toFixed(2));
    const readyForStitching = Math.max(
      0,
      Number((returnedQty - issuedInStitching).toFixed(2))
    );

    const computedStatus =
      pendingQty <= 0 && returnedQty > 0
        ? "Completed"
        : returnedQty > 0
        ? "Partially Completed"
        : e.status;

    await prisma.$executeRawUnsafe(
      `INSERT INTO "PreStitchingLotStatus" (
        "id", "userId", "lotNo", "productSku", "imageUrl",
        "partyId", "partyName", "worksiteType", "processName", "status",
        "hasIssue", "hasReturn",
        "issueDate", "lastReturnDate",
        "issueQty", "returnedQty", "shortQty", "pendingQty",
        "readyForStitching", "issuedInStitching",
        "createdAt", "updatedAt"
      ) VALUES (
        $1, $2, $3, $4, $5,
        $6, $7, $8, $9, $10,
        $11, $12,
        $13, $14,
        $15, $16, $17, $18,
        $19, $20,
        NOW(), NOW()
      )
      ON CONFLICT ("userId", "lotNo") DO UPDATE SET
        "productSku" = EXCLUDED."productSku",
        "imageUrl" = EXCLUDED."imageUrl",
        "partyId" = EXCLUDED."partyId",
        "partyName" = EXCLUDED."partyName",
        "worksiteType" = EXCLUDED."worksiteType",
        "processName" = EXCLUDED."processName",
        "status" = EXCLUDED."status",
        "hasIssue" = EXCLUDED."hasIssue",
        "hasReturn" = EXCLUDED."hasReturn",
        "issueDate" = EXCLUDED."issueDate",
        "lastReturnDate" = EXCLUDED."lastReturnDate",
        "issueQty" = EXCLUDED."issueQty",
        "returnedQty" = EXCLUDED."returnedQty",
        "shortQty" = EXCLUDED."shortQty",
        "pendingQty" = EXCLUDED."pendingQty",
        "readyForStitching" = EXCLUDED."readyForStitching",
        "issuedInStitching" = EXCLUDED."issuedInStitching",
        "updatedAt" = NOW()`,
      crypto.randomUUID(),
      userId,
      e.lotNo,
      e.productSku,
      e.imageUrl,
      e.partyId,
      e.partyName,
      e.worksiteType,
      e.processName,
      computedStatus,
      e.hasIssue,
      e.hasReturn,
      e.issueDate ? new Date(e.issueDate) : null,
      e.lastReturnDate ? new Date(e.lastReturnDate) : null,
      issueQty,
      returnedQty,
      shortQty,
      pendingQty,
      readyForStitching,
      issuedInStitching
    );
  }

  const records = await prisma.$queryRawUnsafe(
    `SELECT
       "id", "userId", "lotNo", "productSku", "imageUrl",
       "partyId", "partyName", "worksiteType", "processName", "status",
       "hasIssue", "hasReturn",
       "issueDate", "lastReturnDate",
       "issueQty", "returnedQty", "shortQty", "pendingQty",
       "readyForStitching", "issuedInStitching",
       "createdAt", "updatedAt"
     FROM "PreStitchingLotStatus"
     WHERE "userId" = $1
     ORDER BY "issueDate" DESC NULLS LAST, "createdAt" DESC`,
    userId
  );

  return { records };
}

export async function updatePreStitchingLotStatusValueRepo(userId, lotNo, status) {
  await ensurePreStitchingLotStatusTable();
  const cleanLot = String(lotNo || "").trim();
  const cleanStatus = String(status || "").trim();
  if (!cleanLot) {
    const err = new Error("Lot number is required.");
    err.statusCode = 400;
    throw err;
  }
  if (!ALLOWED_STATUSES.has(cleanStatus)) {
    const err = new Error("Invalid status value.");
    err.statusCode = 400;
    throw err;
  }

  await prisma.$executeRawUnsafe(
    `UPDATE "PreStitchingLotStatus" SET "status" = $3, "updatedAt" = NOW() WHERE "userId" = $1 AND "lotNo" = $2`,
    userId,
    cleanLot,
    cleanStatus
  );

  return { lotNo: cleanLot, status: cleanStatus };
}
