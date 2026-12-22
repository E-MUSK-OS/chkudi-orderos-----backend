import prisma from "../config/prisma.js";
import { AppError } from "../utils/AppError.js";

// Independent of the seven-day document cache. All report timestamps are instants.
let ready;
export function ensureProcessingReport() {
  if (!ready)
    ready = initialize().catch((error) => {
      ready = undefined;
      throw error;
    });
  return ready;
}

async function initialize() {
  await prisma.$executeRaw`CREATE TABLE IF NOT EXISTS "AmazonProcessingRun" (
    "batchId" text PRIMARY KEY, "ownerId" text NOT NULL, "batchNumber" text NOT NULL,
    "startedBy" text NOT NULL, "startedAt" timestamptz NOT NULL,
    "processedAt" timestamptz NOT NULL, "firstPrintedAt" timestamptz,
    "packedAt" timestamptz, "packedBy" text
  )`;
  await prisma.$executeRaw`ALTER TABLE "AmazonProcessingRun"
    ADD COLUMN IF NOT EXISTS "firstPrintedAt" timestamptz`;
  await prisma.$executeRaw`CREATE INDEX IF NOT EXISTS "AmazonProcessingRun_owner_time"
    ON "AmazonProcessingRun" ("ownerId", "startedAt")`;
  await prisma.$executeRaw`CREATE TABLE IF NOT EXISTS "AmazonProcessingParcel" (
    "batchId" text REFERENCES "AmazonProcessingRun" ("batchId") ON DELETE CASCADE,
    awb text NOT NULL, "orderId" text NOT NULL, "scannedAt" timestamptz, "scannedBy" text,
    PRIMARY KEY ("batchId", awb)
  )`;
}

export function expectedParcels(results) {
  const parcels = new Map();
  for (const item of results) {
    const awb = String(item.awb || "")
      .trim()
      .toUpperCase();
    if (!item.isMatch || !awb || ["N/A", "-", "--"].includes(awb)) continue;
    parcels.set(awb, { awb, orderId: String(item.orderNumber || "") });
  }
  return [...parcels.values()];
}

export async function startRun(tx, batch, staffId, now, receivedAt = now.getTime()) {
  const parcels = expectedParcels(batch.results);
  const elapsed = Number(batch.summary?.processingElapsedMs);
  const startedAt =
    Number.isSafeInteger(elapsed) && elapsed >= 0 && elapsed <= receivedAt
      ? new Date(receivedAt - elapsed)
      : now;
  await tx.$executeRaw`INSERT INTO "AmazonProcessingRun"
    ("batchId","ownerId","batchNumber","startedBy","startedAt","processedAt")
    VALUES (${batch.id},${batch.userId},${batch.batchNumber},${staffId},${startedAt},${now})`;
  await tx.$executeRaw`INSERT INTO "AmazonProcessingParcel" ("batchId",awb,"orderId")
    SELECT ${batch.id}, p.awb, p."orderId"
    FROM jsonb_to_recordset(${JSON.stringify(parcels)}::jsonb) AS p(awb text,"orderId" text)`;
}

export async function recordScan(tx, order, staffId) {
  if (!order.batchId) return;
  const scanned = order.packingScanStatus === "SCANNED";
  await tx.$executeRaw`UPDATE "AmazonProcessingParcel" p
    SET "scannedAt" = CASE WHEN ${scanned} THEN clock_timestamp() ELSE NULL END,
        "scannedBy" = CASE WHEN ${scanned} THEN ${staffId}::text ELSE NULL END
    FROM "AmazonProcessingRun" r
    WHERE r."ownerId" = ${order.userId} AND r."batchId" = ${order.batchId}
      AND p."batchId" = r."batchId" AND p.awb = ${order.awb.trim().toUpperCase()}
      AND (p."scannedAt" IS NULL) = ${scanned}`;
}

// Packing starts on the first print and stops when unprinted matched orders reach zero.
export async function finishPrintedBatch(tx, owner, batchId, staff, results, printedIndices) {
  const matched = results.filter(row => row.isMatch);
  if (!matched.length) return;
  const anyPrinted = matched.some(row => printedIndices.has(row.index));
  if (!anyPrinted) return;
  await tx.$executeRaw`UPDATE "AmazonProcessingRun"
    SET "firstPrintedAt" = COALESCE("firstPrintedAt", clock_timestamp())
    WHERE "ownerId" = ${owner} AND "batchId" = ${batchId} AND "firstPrintedAt" IS NULL`;
  if (!matched.every(row => printedIndices.has(row.index))) return;
  await tx.$executeRaw`UPDATE "AmazonProcessingRun"
    SET "packedAt" = clock_timestamp(), "packedBy" = ${staff}
    WHERE "ownerId" = ${owner} AND "batchId" = ${batchId} AND "packedAt" IS NULL`;
}

export async function packingStatus(req, res) {
  await ensureProcessingReport();
  const [run] = await prisma.$queryRaw`SELECT "firstPrintedAt","packedAt","batchNumber" FROM "AmazonProcessingRun"
    WHERE "ownerId" = ${req.user.id} AND "batchId" = ${req.params.id}`;
  res.json({ success: true, data: run || null });
}

export async function processingReport(req, res) {
  const { from, to } = req.query;
  const day = (value) =>
    typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)
      ? Date.parse(value + "T00:00:00+05:30")
      : NaN;
  const start = day(from);
  const end = day(to) + 86400000;
  if (!(end > start && end - start <= 93 * 86400000)) {
    throw new AppError("Select a date range of 1 to 93 days.", 400);
  }
  await ensureProcessingReport();
  const data = await prisma.$queryRaw`SELECT r.*,
    COALESCE(NULLIF(u."fullName",''),u.username,'Unknown') AS "operator",
    COALESCE(NULLIF(k."fullName",''),k.username) AS "packer",
    COALESCE(items.parcels,'[]'::jsonb) AS parcels
    FROM "AmazonProcessingRun" r
    LEFT JOIN "User" u ON u.id=r."startedBy"
    LEFT JOIN "User" k ON k.id=r."packedBy"
    LEFT JOIN LATERAL (
      SELECT jsonb_agg(jsonb_build_object('awb',p.awb,'orderId',p."orderId",
        'scannedAt',p."scannedAt",'scanner',COALESCE(NULLIF(s."fullName",''),s.username))
        ORDER BY p."scannedAt" NULLS LAST, p.awb) AS parcels
      FROM "AmazonProcessingParcel" p LEFT JOIN "User" s ON s.id=p."scannedBy"
      WHERE p."batchId"=r."batchId"
    ) items ON true
    WHERE r."ownerId"=${req.user.id} AND r."startedAt">=${new Date(start)}
      AND r."startedAt"<${new Date(end)}
    ORDER BY r."startedAt" DESC`;
  res.json({ success: true, data, serverTime: new Date() });
}

export async function deleteProcessingReportRun(req, res) {
  await ensureProcessingReport();
  const deleted = await prisma.$executeRaw`DELETE FROM "AmazonProcessingRun"
    WHERE "ownerId" = ${req.user.id} AND "batchId" = ${req.params.batchId}`;
  if (!deleted) {
    throw new AppError("Processing report record not found.", 404);
  }
  res.json({ success: true, message: "Report deleted." });
}
