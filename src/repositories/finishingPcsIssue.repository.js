import crypto from "node:crypto";
import prisma from "../config/prisma.js";
import { ensurePreFinishingReturnTable } from "./preFinishingReturn.repository.js";
import { ensureFinishingBundleIssueTable } from "./finishingBundleIssue.repository.js";

let tableReady = false;

export async function ensureFinishingPcsIssueTable() {
  if (tableReady) return;
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "FinishingPcsIssue" (
      "id" TEXT NOT NULL, "userId" TEXT NOT NULL, "fpiNo" TEXT NOT NULL,
      "issueDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "expDate" TIMESTAMP(3),
      "previousProcess" TEXT NOT NULL DEFAULT '', "processName" TEXT NOT NULL DEFAULT '',
      "worksiteType" TEXT NOT NULL DEFAULT 'In House', "sourceType" TEXT NOT NULL DEFAULT 'Manual',
      "lotNo" TEXT NOT NULL DEFAULT '', "productSku" TEXT NOT NULL DEFAULT '',
      "partyId" TEXT, "partyName" TEXT NOT NULL DEFAULT '', "partyMobile" TEXT NOT NULL DEFAULT '',
      "partyAddress" TEXT NOT NULL DEFAULT '', "sizeDetails" JSONB NOT NULL DEFAULT '[]'::jsonb,
      "pcsDetails" JSONB NOT NULL DEFAULT '[]'::jsonb, "materials" JSONB NOT NULL DEFAULT '[]'::jsonb,
      "qty" DOUBLE PRECISION NOT NULL DEFAULT 0, "remarks" TEXT NOT NULL DEFAULT '',
      "preparedBy" TEXT NOT NULL DEFAULT '', "issueBy" TEXT NOT NULL DEFAULT '',
      "checkedBy" TEXT NOT NULL DEFAULT '', "status" TEXT NOT NULL DEFAULT 'Open',
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "FinishingPcsIssue_pkey" PRIMARY KEY ("id")
    )
  `);
  await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "FinishingPcsIssue_userId_idx" ON "FinishingPcsIssue" ("userId")`);
  await prisma.$executeRawUnsafe(`ALTER TABLE "FinishingPcsIssue" ADD COLUMN IF NOT EXISTS "previousRecordId" TEXT NOT NULL DEFAULT ''`);
  tableReady = true;
}

const COLUMNS = `"id", "userId", "fpiNo", "issueDate", "expDate", "previousRecordId", "previousProcess", "processName", "worksiteType", "sourceType", "lotNo", "productSku", "partyId", "partyName", "partyMobile", "partyAddress", "sizeDetails", "pcsDetails", "materials", "qty", "remarks", "preparedBy", "issueBy", "checkedBy", "status", "createdAt", "updatedAt"`;
const date = (v) => { if (!v) return null; const d = new Date(v); return Number.isNaN(d.getTime()) ? null : d; };

async function nextNumber(userId) {
  await ensureFinishingBundleIssueTable();
  const now = new Date();
  const fyStart = now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1;
  const prefix = `FPI/${fyStart}-${fyStart + 1}/`;
  const rows = await prisma.$queryRawUnsafe(`SELECT "fpiNo" FROM "FinishingPcsIssue" WHERE "userId"=$1 AND "fpiNo" LIKE $2 UNION ALL SELECT "fpiNo" FROM "FinishingBundleIssue" WHERE "userId"=$1 AND "fpiNo" LIKE $2`, userId, `${prefix}%`);
  const max = (rows || []).reduce((n, r) => Math.max(n, Number(String(r.fpiNo).slice(prefix.length)) || 0), 0);
  return `${prefix}${max + 1}`;
}

export async function getFinishingPcsIssuesRepo(userId) {
  await Promise.all([ensureFinishingPcsIssueTable(), ensurePreFinishingReturnTable()]);
  const [issues, nextFpiNo, parties, prepared, returns, userRows] = await Promise.all([
    prisma.$queryRawUnsafe(`SELECT ${COLUMNS} FROM "FinishingPcsIssue" WHERE "userId"=$1 ORDER BY "createdAt" DESC`, userId),
    nextNumber(userId),
    prisma.$queryRawUnsafe(`SELECT "id", "partyName", COALESCE("phone", '') AS "mobile", CONCAT_WS(', ', NULLIF("addressLine1", ''), NULLIF("addressLine2", ''), NULLIF("city", ''), NULLIF("state", '')) AS "address" FROM "Party" WHERE "userId"=$1 AND "isActive"=true ORDER BY "partyName"`, userId).catch(() => []),
    prisma.$queryRawUnsafe(`SELECT COALESCE("fullName", "username", "email", '') AS name FROM "User" WHERE "id"=$1 LIMIT 1`, userId).catch(() => []),
    prisma.$queryRawUnsafe(`SELECT "id", "pfrNo", "processName", "worksiteType", "lotNo", "productSku", "partyId", "partyName", "partyMobile", "partyAddress", "lots", "bundles", "returnQty" FROM "PreFinishingReturn" WHERE "userId"=$1 ORDER BY "createdAt" DESC`, userId).catch(() => []),
    prisma.$queryRawUnsafe(`SELECT "id", "fullName", "username", "email" FROM "User" WHERE "id"=$1 OR "ownerId"=$1 ORDER BY "fullName" ASC`, userId).catch(() => []),
  ]);
  const processOptions = new Set(["Button Attach", "Button Hole", "Embroidery", "Printing", "Washing", "Ironing", "Folding", "Thread Cutting"]);
  for (const row of returns || []) if (row.processName) processOptions.add(String(row.processName));
  const users = (userRows || []).map((row) => ({ id: row.id, name: String(row.fullName || row.username || row.email || "").trim() })).filter((row) => row.name);
  return { issues, nextFpiNo, parties, preparedBy: prepared?.[0]?.name || "", returns, users, processOptions: Array.from(processOptions) };
}

export async function createFinishingPcsIssueRepo(userId, payload) {
  await Promise.all([ensureFinishingPcsIssueTable(), ensurePreFinishingReturnTable()]);
  const id = crypto.randomUUID();
  const fpiNo = String(payload.fpiNo || await nextNumber(userId)).trim();
  const sizeDetails = Array.isArray(payload.sizeDetails) ? payload.sizeDetails : [];
  const pcsDetails = Array.isArray(payload.pcsDetails) ? payload.pcsDetails : [];
  const materials = Array.isArray(payload.materials) ? payload.materials : [];
  const qty = Number(payload.qty) || pcsDetails.reduce((sum, row) => sum + (Number(row.issueQty) || 0), 0);
  if (payload.previousRecordId) {
    const sourceRows = await prisma.$queryRawUnsafe(`SELECT "id", "bundles" FROM "PreFinishingReturn" WHERE "id"=$1 AND "userId"=$2 LIMIT 1`, String(payload.previousRecordId), userId);
    if (!sourceRows?.length) { const e = new Error("Selected past process record was not found"); e.statusCode = 400; throw e; }
    const priorRows = await prisma.$queryRawUnsafe(`SELECT "pcsDetails" FROM "FinishingPcsIssue" WHERE "userId"=$1 AND "previousRecordId"=$2`, userId, String(payload.previousRecordId));
    const available = new Map(); const issued = new Map();
    for (const b of sourceRows[0].bundles || []) { const key=String(b.size||"-"); available.set(key,(available.get(key)||0)+(Number(b.returnQty??b.qty)||0)); }
    for (const issue of priorRows || []) for (const row of issue.pcsDetails || []) { const key=String(row.size||"-"); issued.set(key,(issued.get(key)||0)+(Number(row.issueQty)||0)); }
    for (const row of pcsDetails) { const size=String(row.size||"-"); const request=Number(row.issueQty)||0; if(request<0 || request>(available.get(size)||0)-(issued.get(size)||0)+0.00001){const e=new Error(`Issue quantity exceeds the available ${size} pieces for the selected past process.`);e.statusCode=400;throw e;} }
  }
  const inserted = await prisma.$queryRawUnsafe(`INSERT INTO "FinishingPcsIssue" (${COLUMNS}) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17::jsonb,$18::jsonb,$19::jsonb,$20,$21,$22,$23,$24,$25,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP) RETURNING ${COLUMNS}`,
    id, userId, fpiNo, date(payload.issueDate) || new Date(), date(payload.expDate), String(payload.previousRecordId || ""), String(payload.previousProcess || ""), String(payload.processName || ""), String(payload.worksiteType || "In House"), String(payload.sourceType || "Manual"), String(payload.lotNo || ""), String(payload.productSku || ""), payload.partyId ? String(payload.partyId) : null, String(payload.partyName || ""), String(payload.partyMobile || ""), String(payload.partyAddress || ""), JSON.stringify(sizeDetails), JSON.stringify(pcsDetails), JSON.stringify(materials), qty, String(payload.remarks || ""), String(payload.preparedBy || ""), String(payload.issueBy || ""), String(payload.checkedBy || ""), String(payload.status || "Open"));
  return inserted[0];
}

export async function deleteFinishingPcsIssueRepo(userId, id) {
  await ensureFinishingPcsIssueTable();
  const rows = await prisma.$queryRawUnsafe(`DELETE FROM "FinishingPcsIssue" WHERE "id"=$1 AND "userId"=$2 RETURNING "id"`, id, userId);
  if (!rows?.length) { const e = new Error("Finishing Pcs Issue not found"); e.statusCode = 404; throw e; }
  return { id };
}
