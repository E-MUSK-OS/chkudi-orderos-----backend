import axios from "axios";
import { basePrisma } from "../../../config/prisma.js";
import { publicConfig, readPublicToken } from "../auth/publicPolicy.js";
import { exchangeRefreshToken } from "../client/spApiClient.js";
import { SP_API_REGIONS } from "../common/constants.js";
import { connected, catalog } from "./vendorPoSync.js";
import { fetchOrders, normalizePo, requirePo } from "./vendorPo.js";
import { attachStatuses } from "./vendorStatus.js";
import { transactionResult } from "./vendorAck.js";
import { buildDocument, digest } from "./vendorDocuments.js";
import { fetchActivity } from "./vendorActivity.js";

const paths = { asn: "/vendor/shipping/v1/shipmentConfirmations", invoice: "/vendor/payments/v1/invoices" };

async function sendDocument(token, kind, payload) {
  const response = await axios.post(SP_API_REGIONS.EU.endpoint + paths[kind], payload, {
    headers: { "x-amz-access-token": token }, timeout: 25000, maxRedirects: 0,
  });
  return response.data;
}

export async function submitDocument(db, scope, poNumber, document, send) {
  const { id: number, quantities, payload } = document;
  const id = "vdoc_" + digest([scope.marketplaceAccountId, scope.syncType, number.toUpperCase()]);
  const details = { number, poNumber, quantities };
  const data = { ...scope, status: "SENDING", triggeredBy: "MANUAL", details, startedAt: new Date(), completedAt: null };
  // Claim before sending. A lost HTTP response must not allow a second invoice or ASN.
  await db.$transaction(async tx => {
    const logs = tx.amazonSyncLog;
    const previous = await logs.findUnique({ where: { id } });
    requirePo(!previous || previous.status === "FAILED", "Document already submitted. Check submission history.");
    const prior = await logs.findMany({
      where: { ...scope, status: { not: "FAILED" }, details: { path: ["poNumber"], equals: poNumber } },
      select: { details: true },
    });
    const used = new Map();
    for (const log of prior) for (const q of log.details.quantities) {
      used.set(q.sequence, (used.get(q.sequence) ?? 0) + q.amount);
    }
    for (const q of quantities) requirePo((used.get(q.sequence) ?? 0) + q.amount <= q.limit,
      "Line " + q.sequence + " exceeds the remaining accepted units after earlier OrderOS submissions.");
    if (previous) await logs.update({ where: { id }, data });
    else await logs.create({ data: { id, ...data } });
  }, { isolationLevel: "Serializable" });
  let response;
  try {
    response = await send(payload);
  } catch (err) {
    const rejected = [400, 401, 403, 404, 422, 429].includes(err.response?.status);
    await db.amazonSyncLog.update({ where: { id }, data: { status: rejected ? "FAILED" : "UNKNOWN" } });
    requirePo(false, rejected ? "Amazon rejected this submission (" + err.response.status + "). Check the document and permissions."
      : "Unknown submission outcome. Check Vendor Central before sending anything else.");
  }
  const transactionId = response?.payload?.transactionId;
  const valid = typeof transactionId === "string" && /^[a-zA-Z0-9_:-][a-zA-Z0-9._:-]{0,249}$/.test(transactionId);
  const status = valid ? "PROCESSING" : "UNKNOWN";
  await db.amazonSyncLog.update({ where: { id }, data: {
    status, details: valid ? { ...details, transactionId } : details,
  } });
  return { status };
}

export async function vendorOperations(userId, input) {
  const { accountId, kind, action, poNumber } = input;
  requirePo(kind === "asn" || kind === "invoice", "Select ASN or invoice.");
  const account = await connected(userId, accountId);
  const scope = { userId, marketplaceAccountId: accountId, syncType: kind === "asn" ? "VENDOR_ASN" : "VENDOR_INVOICE" };
  const logs = basePrisma.amazonSyncLog;
  if (action === "history") {
    const records = await logs.findMany({ where: scope, orderBy: { startedAt: "desc" }, take: 100 });
    return { rows: records.map(r => ({
      id: r.id, number: r.details.number, po: r.details.poNumber, status: r.status,
      submitted: r.startedAt, transaction: r.details.transactionId,
    })) };
  }
  const config = publicConfig("VENDOR");
  const { accessToken: token } = await exchangeRefreshToken(readPublicToken(config, account, account.connection), config);
  if (action === "list") return fetchActivity(token, input);
  if (action === "status") {
    requirePo(typeof input.id === "string", "Choose a submitted document.");
    const log = await logs.findFirst({ where: { ...scope, id: input.id } });
    requirePo(log?.status === "PROCESSING" && log.details.transactionId, "Refresh submission history.");
    const status = await transactionResult(token, log);
    if (status !== "PROCESSING") await logs.updateMany({
      where: { ...scope, id: log.id, startedAt: log.startedAt, status: "PROCESSING" },
      data: { status, completedAt: new Date() },
    });
    return { status };
  }
  if (action === "orders") {
    const orders = await fetchOrders(token, { from: input.from, to: input.to });
    return { rows: orders.map(o => ({ number: o.purchaseOrderNumber, status: o.purchaseOrderState,
      vendor: o.orderDetails?.sellingParty?.partyId, destination: o.orderDetails?.shipToParty?.partyId,
      date: o.orderDetails?.purchaseOrderDate })) };
  }
  requirePo(["load", "preview", "submit"].includes(action) && typeof poNumber === "string" && poNumber, "Select a PO.");
  const query = { number: poNumber };
  const orders = await fetchOrders(token, query);
  await attachStatuses(token, orders, query);
  const order = orders[0];
  const po = normalizePo(order, await catalog(userId, orders));
  if (action === "load") return {
    poNumber: po.poNumber, revision: po.amazonRevision, state: po.amazonState,
    vendor: po.vendorCode, destination: order.orderDetails.shipToParty?.partyId,
    billing: order.orderDetails.billToParty?.partyId || order.orderDetails.shipToParty?.partyId,
    items: po.items.map(i => ({ sequence: i.sequence, asin: i.asin, sku: i.sku, ordered: i.quantity, limit: i.packableQuantity,
      cost: i.unitPrice, amount: 0, hsn: String(i.hsn ?? ""), gst: String(i.taxRate ?? "") })),
  };
  const doc = buildDocument(order, po, input);
  if (action === "preview") return {
    payload: doc.payload, review: doc.review, lines: doc.quantities.length,
    units: doc.quantities.reduce((sum, q) => sum + q.amount, 0),
  };
  requirePo(input.review === doc.review && input.confirm === doc.id, "Review the current document and confirm its number.");
  return submitDocument(basePrisma, scope, po.poNumber, doc, payload => sendDocument(token, kind, payload));
}
