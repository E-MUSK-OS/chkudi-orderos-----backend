import axios from "axios";
import { createHash } from "node:crypto";
import prisma from "../../../config/prisma.js";
import { SP_API_REGIONS } from "../common/constants.js";
import { exchangeRefreshToken } from "../client/spApiClient.js";
import { publicConfig, readPublicToken } from "../auth/publicPolicy.js";
import { amazonRead } from "./vendorOrders.js";
import { fetchOrders, normalizePo, requirePo } from "./vendorPo.js";
import { attachStatuses } from "./vendorStatus.js";
import { connected, catalog, storeFor, processOrders } from "./vendorPoSync.js";

const reasons = ["TemporarilyUnavailable", "InvalidProductIdentifier", "ObsoleteProduct"];
const syncType = "VENDOR_ACK";
const claimId = (po) =>
  "vack_" +
  createHash("sha256")
    .update(JSON.stringify([po.userId, po.vendorAccountId, po.poNumber]))
    .digest("hex");

export function buildAcknowledgement(po, order, fresh, request) {
  requirePo(
    request.confirm === po.poNumber &&
      request.revision === po.amazonRevision &&
      fresh.amazonRevision === po.amazonRevision &&
      fresh.poNumber === po.poNumber &&
      fresh.vendorCode === po.vendorCode,
    "PO changed. Refresh and review again.",
  );
  requirePo(
    po.status === "Uploaded" &&
      po.amazonState === "Pending acceptance" &&
      fresh.amazonState === "Pending acceptance" &&
      order.purchaseOrderState === "New" &&
      order.vendorStatus?.purchaseOrderStatus === "OPEN" &&
      po.items.every((i) => i.scannedQuantity === 0),
    "Only an open, unconfirmed and unscanned Amazon PO can be acknowledged.",
  );
  const { decisions, shipDate, deliveryDate } = request;
  requirePo(Array.isArray(decisions) && decisions.length === fresh.items.length, "Review every PO line.");
  const dates = {};
  for (const [field, date] of [
    ["scheduledShipDate", shipDate],
    ["scheduledDeliveryDate", deliveryDate],
  ]) {
    if (!date) continue;
    const ms = Date.parse(date + "T00:00:00+05:30");
    requirePo(
      typeof date === "string" &&
        /^\d{4}-\d\d-\d\d$/.test(date) &&
        Number.isFinite(ms) &&
        new Date(ms + 19800000).toISOString().slice(0, 10) === date &&
        ms + 86400000 > Date.now(),
      "Check the scheduled date.",
    );
    dates[field] = new Date(ms).toISOString();
  }
  requirePo(!shipDate || !deliveryDate || shipDate <= deliveryDate, "Delivery cannot precede shipping.");
  const items = order.orderDetails.items.map((line, idx) => {
    const decision = decisions[idx];
    const pack = fresh.items[idx].rawData["Pack size"];
    const accepted = decision?.accepted;
    requirePo(
      decision?.sequence === String(line.itemSequenceNumber) &&
        Number.isSafeInteger(accepted) &&
        accepted >= 0 &&
        accepted <= fresh.items[idx].quantity &&
        accepted % pack === 0,
      "Enter accepted pieces in whole packs within each ordered quantity.",
    );
    requirePo(Number(line.netCost.amount) > 0, "Amazon requires a positive unit cost.");
    const acceptedPacks = accepted / pack;
    const rejectedPacks = line.orderedQuantity.amount - acceptedPacks;
    const itemAcknowledgements = [];
    if (acceptedPacks)
      itemAcknowledgements.push({
        acknowledgementCode: "Accepted",
        acknowledgedQuantity: { ...line.orderedQuantity, amount: acceptedPacks },
        ...dates,
      });
    if (rejectedPacks) {
      requirePo(reasons.includes(decision.reason), "Choose a reason for each rejected quantity.");
      itemAcknowledgements.push({
        acknowledgementCode: "Rejected",
        acknowledgedQuantity: { ...line.orderedQuantity, amount: rejectedPacks },
        rejectionReason: decision.reason,
      });
    }
    const {
      itemSequenceNumber,
      amazonProductIdentifier,
      vendorProductIdentifier,
      orderedQuantity,
      netCost,
      listPrice,
      discountMultiplier,
    } = line;
    requirePo(!discountMultiplier || listPrice, "Confirm the book list price in Vendor Central.");
    return {
      itemSequenceNumber,
      amazonProductIdentifier,
      vendorProductIdentifier,
      orderedQuantity,
      netCost,
      listPrice,
      discountMultiplier,
      itemAcknowledgements,
    };
  });
  return {
    acknowledgements: [
      {
        purchaseOrderNumber: order.purchaseOrderNumber,
        sellingParty: { partyId: order.orderDetails.sellingParty.partyId },
        acknowledgementDate: new Date().toISOString(),
        items,
      },
    ],
  };
}

// Claim before the network write. Only a definitive failure permits another submission.
export async function submitOnce(db, po, payload, send) {
  const id = claimId(po);
  const previous = await db.amazonSyncLog.findUnique({ where: { id } });
  requirePo(
    !previous || previous.status === "FAILED",
    "Already submitted. Refresh Amazon status before taking further action.",
  );
  const details = {
    poId: po.id,
    poNumber: po.poNumber,
    storeId: po.storeId,
    revision: po.amazonRevision,
    items: payload.acknowledgements[0].items.map((i) => ({
      line: i.itemSequenceNumber,
      decisions: i.itemAcknowledgements,
    })),
  };
  const data = {
    userId: po.userId,
    marketplaceAccountId: po.vendorAccountId,
    syncType,
    status: "SENDING",
    triggeredBy: "MANUAL",
    details,
    startedAt: new Date(),
    completedAt: null,
  };
  await db.$transaction(
    async (tx) => {
      const current = await tx.requestedPO.findFirst({
        where: { id: po.id, userId: po.userId, updatedAt: po.updatedAt },
      });
      requirePo(current, "PO changed during review.");
      if (previous) {
        const result = await tx.amazonSyncLog.updateMany({
          where: { id, status: "FAILED", startedAt: previous.startedAt },
          data,
        });
        requirePo(result.count === 1, "This PO is already being submitted.");
      } else await tx.amazonSyncLog.create({ data: { id, ...data } });
    },
    { isolationLevel: "Serializable" },
  );
  let body;
  try {
    body = await send(payload);
  } catch (error) {
    const failed = [400, 401, 403, 404, 422, 429].includes(error.response?.status);
    await db.amazonSyncLog.update({ where: { id }, data: { status: failed ? "FAILED" : "UNKNOWN" } });
    requirePo(
      false,
      failed
        ? "Amazon rejected the request. Check permissions, quantities and dates before retrying."
        : "Submission outcome unknown. Check Vendor Central before taking further action.",
    );
  }
  const transactionId = body?.payload?.transactionId;
  const valid = typeof transactionId === "string" && /^[a-zA-Z0-9._:-]{1,250}$/.test(transactionId);
  const status = valid ? "PROCESSING" : "UNKNOWN";
  await db.amazonSyncLog.update({
    where: { id },
    data: { status, details: valid ? { ...details, transactionId } : details },
  });
  return { status, transactionId: valid ? transactionId : null };
}

export async function transactionResult(token, log, read = amazonRead) {
  const id = log.details.transactionId;
  const response = await read(token, "/vendor/transactions/v1/transactions/" + encodeURIComponent(id), {});
  const result = response?.payload?.transactionStatus;
  requirePo(result?.transactionId === id, "Could not verify Amazon transaction.");
  return result.status === "Success" ? "SUCCESS" : result.status === "Failure" ? "FAILED" : "PROCESSING";
}

export async function handleAcknowledgement(userId, input, submit = false) {
  requirePo(typeof input.poId === "string" && input.poId.length, "Select an imported PO.");
  const po = await prisma.requestedPO.findFirst({
    where: { userId, id: input.poId, vendorAccountId: { not: null } },
  });
  requirePo(po, "Amazon PO not found.");
  const { storeId, vendorAccountId: accountId, poNumber: number } = po;
  await storeFor(prisma, userId, storeId);
  const link = await prisma.vendorPoLink.findFirst({
    where: { userId, OR: [{ storeId }, { accountId, vendorCode: po.vendorCode }] },
  });
  requirePo(
    !link || (link.storeId === storeId && link.vendorCode === po.vendorCode && link.accountId === accountId),
    "Vendor mapping changed. Check the linked store.",
  );
  const account = await connected(userId, accountId);
  const config = publicConfig("VENDOR");
  const { accessToken: token } = await exchangeRefreshToken(
    readPublicToken(config, account, account.connection),
    config,
  );
  const id = claimId(po);
  const log = await prisma.amazonSyncLog.findUnique({ where: { id } });
  let status = log?.status;
  if (!submit && status === "PROCESSING") {
    status = await transactionResult(token, log);
  }
  const orders = await fetchOrders(token, { number });
  await attachStatuses(token, orders, { number });
  const index = await catalog(userId, orders);
  const fresh = normalizePo(orders[0], index);
  requirePo(fresh.vendorCode === po.vendorCode, "The ordering vendor changed.");
  if (submit) {
    const payload = buildAcknowledgement(po, orders[0], fresh, input);
    return submitOnce(prisma, po, payload, async (body) => {
      const response = await axios.post(
        SP_API_REGIONS.EU.endpoint + "/vendor/orders/v1/acknowledgements",
        body,
        { headers: { "x-amz-access-token": token }, timeout: 15000, maxRedirects: 0 },
      );
      return response.data;
    });
  }
  // Transaction processing can finish before the item status API catches up.
  if (status === "SUCCESS" && ["Pending acceptance", "Status unavailable", "Review required"].includes(fresh.amazonState))
    status = "PROCESSING";
  const result = await prisma.$transaction(
    async (db) => {
      const synced = await processOrders(db, userId, { storeId, accountId }, orders, index, false, true);
      if (log?.status === "PROCESSING" && status !== "PROCESSING")
        await db.amazonSyncLog.updateMany({
          where: { id, status: "PROCESSING", startedAt: log.startedAt },
          data: { status, completedAt: new Date() },
        });
      return synced;
    },
    { isolationLevel: "Serializable" },
  );
  return {
    status: status ?? "NONE",
    transactionId: log?.details?.transactionId,
    amazonState: fresh.amazonState,
    reviewRequired: result.rows[0]?.state === "Changed",
  };
}

export async function pollAcknowledgements() {
  const jobs = await prisma.amazonSyncLog.findMany({
    where: { syncType, status: "PROCESSING" },
    orderBy: { startedAt: "asc" },
  });
  for (const job of jobs) {
    try {
      await handleAcknowledgement(job.userId, { poId: job.details.poId });
    } catch {
      console.warn("Vendor acknowledgement status check failed.");
    }
  }
}
