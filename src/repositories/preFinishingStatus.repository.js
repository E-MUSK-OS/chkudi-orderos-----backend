import crypto from "crypto";
import prisma from "../config/prisma.js";
import { ensurePreFinishingIssueTable } from "./preFinishingIssue.repository.js";
import { ensurePreFinishingReturnTable } from "./preFinishingReturn.repository.js";
import { ensureFinishingBundleIssueTable } from "./finishingBundleIssue.repository.js";

let tableEnsured = false;

export async function ensurePreFinishingLotStatusTable() {
  if (tableEnsured) return;
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "PreFinishingLotStatus" (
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
      "readyForFinishing" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "issuedInFinishing" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "PreFinishingLotStatus_pkey" PRIMARY KEY ("id")
    )
  `);
  await prisma.$executeRawUnsafe(`
    CREATE UNIQUE INDEX IF NOT EXISTS "PreFinishingLotStatus_userId_lotNo_key"
    ON "PreFinishingLotStatus"("userId", "lotNo")
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "PreFinishingLotStatus_userId_idx"
    ON "PreFinishingLotStatus"("userId")
  `);
  tableEnsured = true;
}

const safeQuery = async (sql, ...params) => {
  try { return await prisma.$queryRawUnsafe(sql, ...params); }
  catch { return []; }
};
const splitCsv = (val) => String(val || "").split(",").map((s) => s.trim()).filter(Boolean);

function lotEntries(record) {
  if (Array.isArray(record.lots) && record.lots.length) {
    return record.lots.map((l) => ({
      lotNo: String(l?.lotNo || "").trim(),
      productSku: String(l?.productSku || "").trim(),
      qty: Number(l?.qty ?? l?.issueQty ?? 0) || 0,
    })).filter((l) => l.lotNo);
  }
  const lotNos = splitCsv(record.lotNo);
  const skus = splitCsv(record.productSku);
  return lotNos.map((lotNo, idx) => ({ lotNo, productSku: skus[idx] || skus[0] || "", qty: 0 }));
}

function bundleQuantity(bundles, lotNo, keys, fallbackLotNo) {
  return (Array.isArray(bundles) ? bundles : [])
    .filter((b) => String(b?.lotNo || fallbackLotNo || "").trim() === lotNo)
    .reduce((sum, b) => sum + keys.reduce((value, key) => value || (Number(b?.[key]) || 0), 0), 0);
}

export async function syncAndGetPreFinishingStatusRepo(userId) {
  await Promise.all([
    ensurePreFinishingIssueTable(),
    ensurePreFinishingReturnTable(),
    ensureFinishingBundleIssueTable(),
  ]);
  await ensurePreFinishingLotStatusTable();

  const [targets, issues, returns, finishingIssues] = await Promise.all([
    safeQuery(`SELECT "lotNo", "productSku", "imageUrl", "partyName", "startDate", "createdAt"
      FROM "ProductionTarget" WHERE "userId" = $1`, userId),
    safeQuery(`SELECT "id", "pfiNo", "issueDate", "worksiteType", "processName", "lotNo", "productSku",
      "partyId", "partyName", "lots", "bundles", "qty", "status", "createdAt"
      FROM "PreFinishingIssue" WHERE "userId" = $1 ORDER BY "createdAt" ASC`, userId),
    safeQuery(`SELECT "id", "pfrNo", "returnDate", "worksiteType", "processName", "lotNo", "productSku",
      "partyId", "partyName", "lots", "bundles", "returnQty", "shortQty", "status", "createdAt"
      FROM "PreFinishingReturn" WHERE "userId" = $1 ORDER BY "createdAt" ASC`, userId),
    safeQuery(`SELECT "id", "fpiNo", "issueDate", "worksiteType", "processName", "lotNo", "productSku",
      "partyId", "partyName", "lots", "bundles", "qty", "status", "createdAt"
      FROM "FinishingBundleIssue" WHERE "userId" = $1 ORDER BY "createdAt" ASC`, userId),
  ]);

  const targetByLot = new Map();
  for (const target of targets) {
    const lotNo = String(target.lotNo || "").trim();
    if (lotNo && !targetByLot.has(lotNo)) targetByLot.set(lotNo, target);
  }
  const map = new Map();
  const ensureLot = (lotNo) => {
    if (!map.has(lotNo)) {
      const target = targetByLot.get(lotNo);
      map.set(lotNo, {
        lotNo,
        productSku: String(target?.productSku || "").trim(),
        imageUrl: target?.imageUrl || null,
        partyId: null,
        partyName: String(target?.partyName || "").trim(),
        worksiteType: "In House",
        processName: "",
        status: "Open",
        hasIssue: false,
        hasReturn: false,
        issueDate: target?.startDate || target?.createdAt || null,
        lastReturnDate: null,
        issueQty: 0,
        returnedQty: 0,
        shortQty: 0,
      });
    }
    return map.get(lotNo);
  };

  for (const issue of issues) {
    const lots = lotEntries(issue);
    if (!lots.length) continue;
    const explicitQty = lots.reduce((sum, lot) => sum + (lot.qty > 0 ? lot.qty : 0), 0);
    for (const lot of lots) {
      const row = ensureLot(lot.lotNo);
      row.hasIssue = true;
      if (lot.productSku) row.productSku = lot.productSku;
      if (issue.partyId) row.partyId = issue.partyId;
      if (issue.partyName) row.partyName = String(issue.partyName).trim();
      if (issue.worksiteType) row.worksiteType = String(issue.worksiteType).trim();
      if (issue.processName) row.processName = String(issue.processName).trim();
      const date = issue.issueDate || issue.createdAt;
      if (date && (!row.issueDate || new Date(date) < new Date(row.issueDate))) row.issueDate = date;
      const perLotBundles = bundleQuantity(issue.bundles, lot.lotNo, ["qty", "bundleQty"], issue.lotNo);
      const issueQtyForLot = explicitQty > 0
        ? lot.qty
        : perLotBundles > 0
          ? perLotBundles
          : Number(issue.qty || 0) / lots.length;
      row.issueQty += issueQtyForLot;
    }
  }

  for (const ret of returns) {
    const lots = lotEntries(ret);
    if (!lots.length) continue;
    const explicitQty = lots.reduce((sum, lot) => sum + (lot.qty > 0 ? lot.qty : 0), 0);
    const bundles = Array.isArray(ret.bundles) ? ret.bundles : [];
    for (const lot of lots) {
      const row = ensureLot(lot.lotNo);
      row.hasReturn = true;
      if (lot.productSku && !row.productSku) row.productSku = lot.productSku;
      if (ret.partyId && !row.partyId) row.partyId = ret.partyId;
      if (ret.partyName && !row.partyName) row.partyName = String(ret.partyName).trim();
      if (ret.worksiteType) row.worksiteType = String(ret.worksiteType).trim();
      if (ret.processName && !row.processName) row.processName = String(ret.processName).trim();
      const date = ret.returnDate || ret.createdAt;
      if (date && (!row.lastReturnDate || new Date(date) > new Date(row.lastReturnDate))) row.lastReturnDate = date;
      const bundleReturnQty = bundleQuantity(bundles, lot.lotNo, ["returnQty", "qty"], ret.lotNo);
      const bundleShortQty = bundleQuantity(bundles, lot.lotNo, ["shortQty"], ret.lotNo);
      const returnedQtyForLot = explicitQty > 0
        ? lot.qty
        : bundleReturnQty > 0
          ? bundleReturnQty
          : Number(ret.returnQty || 0) / lots.length;
      row.returnedQty += returnedQtyForLot;
      row.shortQty += bundleShortQty > 0 ? bundleShortQty : Number(ret.shortQty || 0) / lots.length;
    }
  }

  for (const issue of finishingIssues) {
    const lots = lotEntries(issue);
    if (!lots.length) continue;
    const bundles = Array.isArray(issue.bundles) ? issue.bundles : [];
    for (const lot of lots) {
      const row = ensureLot(lot.lotNo);
      const issuedQtyForLot = bundleQuantity(bundles, lot.lotNo, ["qty"], issue.lotNo);
      row.issuedInFinishing = (row.issuedInFinishing || 0) + (
        issuedQtyForLot > 0 ? issuedQtyForLot : Number(issue.qty || 0) / lots.length
      );
    }
  }

  const activeLots = [...map.values()];
  const activeLotNos = activeLots.map((row) => row.lotNo);
  if (activeLotNos.length) {
    await prisma.$executeRawUnsafe(
      `DELETE FROM "PreFinishingLotStatus" WHERE "userId" = $1 AND NOT ("lotNo" = ANY($2::text[]))`,
      userId, activeLotNos
    );
  } else {
    await prisma.$executeRawUnsafe(`DELETE FROM "PreFinishingLotStatus" WHERE "userId" = $1`, userId);
  }

  for (const row of activeLots) {
    const issueQty = Number(row.issueQty.toFixed(2));
    const returnedQty = Number(row.returnedQty.toFixed(2));
    const shortQty = Number(row.shortQty.toFixed(2));
    const pendingQty = Math.max(0, Number((issueQty - returnedQty - shortQty).toFixed(2)));
    const issuedInFinishing = Number((row.issuedInFinishing || 0).toFixed(2));
    const readyForFinishing = Math.max(0, Number((returnedQty - issuedInFinishing).toFixed(2)));
    const status = issueQty > 0 && pendingQty <= 0 ? "Completed" : returnedQty > 0 || shortQty > 0 ? "Partially Completed" : "Open";
    await prisma.$executeRawUnsafe(
      `INSERT INTO "PreFinishingLotStatus" (
        "id", "userId", "lotNo", "productSku", "imageUrl", "partyId", "partyName",
        "worksiteType", "processName", "status", "hasIssue", "hasReturn", "issueDate", "lastReturnDate",
        "issueQty", "returnedQty", "shortQty", "pendingQty", "readyForFinishing", "issuedInFinishing", "createdAt", "updatedAt"
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,NOW(),NOW())
      ON CONFLICT ("userId", "lotNo") DO UPDATE SET
        "productSku"=EXCLUDED."productSku", "imageUrl"=EXCLUDED."imageUrl", "partyId"=EXCLUDED."partyId",
        "partyName"=EXCLUDED."partyName", "worksiteType"=EXCLUDED."worksiteType", "processName"=EXCLUDED."processName",
        "status"=EXCLUDED."status", "hasIssue"=EXCLUDED."hasIssue", "hasReturn"=EXCLUDED."hasReturn",
        "issueDate"=EXCLUDED."issueDate", "lastReturnDate"=EXCLUDED."lastReturnDate",
        "issueQty"=EXCLUDED."issueQty", "returnedQty"=EXCLUDED."returnedQty", "shortQty"=EXCLUDED."shortQty",
        "pendingQty"=EXCLUDED."pendingQty", "readyForFinishing"=EXCLUDED."readyForFinishing",
        "issuedInFinishing"=EXCLUDED."issuedInFinishing", "updatedAt"=NOW()`,
      crypto.randomUUID(), userId, row.lotNo, row.productSku, row.imageUrl, row.partyId, row.partyName,
      row.worksiteType, row.processName, status, row.hasIssue, row.hasReturn,
      row.issueDate ? new Date(row.issueDate) : null, row.lastReturnDate ? new Date(row.lastReturnDate) : null,
      issueQty, returnedQty, shortQty, pendingQty, readyForFinishing, issuedInFinishing
    );
  }

  const records = await prisma.$queryRawUnsafe(
    `SELECT "id", "userId", "lotNo", "productSku", "imageUrl", "partyId", "partyName",
      "worksiteType", "processName", "status", "hasIssue", "hasReturn", "issueDate", "lastReturnDate",
      "issueQty", "returnedQty", "shortQty", "pendingQty", "readyForFinishing", "issuedInFinishing",
      "createdAt", "updatedAt"
     FROM "PreFinishingLotStatus" WHERE "userId" = $1
     ORDER BY "issueDate" DESC NULLS LAST, "lotNo" ASC`,
    userId
  );
  return { records: (Array.isArray(records) ? records : []).map((r) => ({
    ...r,
    issueQty: Number(r.issueQty || 0), returnedQty: Number(r.returnedQty || 0),
    shortQty: Number(r.shortQty || 0), pendingQty: Number(r.pendingQty || 0),
    readyForFinishing: Number(r.readyForFinishing || 0), issuedInFinishing: Number(r.issuedInFinishing || 0),
  })) };
}
