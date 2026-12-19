import { MARKETPLACE_IDS } from "../common/constants.js";
import { amazonRead } from "./vendorOrders.js";
import { requirePo } from "./vendorPo.js";

const marketplaceId = MARKETPLACE_IDS.IN.id;
const shipments = "/vendor/shipping/v1/shipments";
const invoices = "/finances/invoices/2026-06-25/invoices";
const payments = "/finances/remittances/2026-03-17/remittances";
const money = m => m?.currencyAmount != null ? m.currencyCode + " " + m.currencyAmount : null;
const join = values => [...new Set(values.filter(Boolean))].join(", ") || null;

function shipment(s) {
  const t = s.transportationDetails;
  const c = t?.carrierDetails;
  return {
    number: s.vendorShipmentIdentifier,
    status: s.currentShipmentStatus,
    purchaseOrders: join((s.purchaseOrders ?? []).map(p => p.purchaseOrderNumber)),
    reference: s.buyerReferenceNumber,
    carrier: c?.name || c?.code,
    tracking: join([c?.shipmentReferenceNumber, ...(s.containers ?? []).map(x => x.trackingNumber)]),
    bol: t?.billOfLadingNumber,
    shipped: t?.shippedDate || s.shipmentConfirmDate,
    eta: t?.estimatedDeliveryDate,
    delivered: t?.shipmentDeliveryDate,
    updated: s.currentshipmentStatusDate,
  };
}

function invoice(i) {
  return {
    number: i.invoiceNumber, status: i.invoiceStatus, type: i.invoiceType,
    issued: i.issueDate, due: i.dueDate, amount: money(i.invoiceAmount),
    settlement: join((i.invoiceSettlementBreakdowns ?? []).map(b => b.breakdownType + " " + money(b.breakdownAmount))),
    updated: i.lastUpdatedDate,
  };
}

function payment(p) {
  return { number: p.paymentNumber || p.uniquePaymentId, paymentId: p.uniquePaymentId,
    date: p.paymentDate, status: p.remittanceStatus, method: p.paymentMethod,
    amount: money(p.paymentAmount), lines: p.lineItemCount };
}

export async function fetchActivity(token, input, read = amazonRead) {
  const { view, from, to, paymentId, nextToken } = input;
  requirePo(["shipments", "invoices", "payments", "lines"].includes(view), "Choose a Vendor activity.");
  requirePo(!nextToken || (typeof nextToken === "string" && nextToken.length <= 12000), "Invalid page.");
  let path, params;
  if (view === "lines") {
    requirePo(typeof paymentId === "string" && /^[\w:+=./-]{1,500}$/.test(paymentId) && ![".", ".."].includes(paymentId), "Choose a payment.");
    path = payments + "/" + encodeURIComponent(paymentId);
    params = { marketplaceId, nextTokenForLineItems: nextToken };
  } else {
    const date = day => {
      requirePo(typeof day === "string" && /^\d{4}-\d\d-\d\d$/.test(day) &&
        Number.isFinite(Date.parse(day)) && new Date(day).toISOString().startsWith(day), "Check report dates.");
      return Date.parse(day + "T00:00:00+05:30");
    };
    const start = date(from), end = date(to) + 86400000;
    requirePo(start < end && end - start <= 90 * 86400000 && end - 86400000 <= Date.now(), "Choose up to 90 days ending today or earlier.");
    const after = new Date(start).toISOString();
    const before = new Date(Math.min(Date.now(), end)).toISOString();
    if (view === "shipments") {
      path = shipments;
      params = { createdAfter: after, createdBefore: before, limit: 50, nextToken };
    } else if (view === "invoices") {
      path = invoices;
      params = { marketplaceId, fromIssueDate: after, toIssueDate: before, nextToken };
    } else {
      path = payments;
      params = { marketplaceId, startDate: after, endDate: before, nextToken };
    }
  }
  const response = await read(token, path, params);
  const page = view === "shipments" ? response?.payload : response;
  const [rows, format] = {
    shipments: [page?.shipments, shipment],
    invoices: [page?.invoices, invoice],
    payments: [page?.remittances, payment],
    lines: [page?.remittanceItems, r => ({
      number: r.invoiceNumber, issued: r.invoiceIssueDate, type: r.invoiceType,
      total: money(r.totalAmount), withheld: money(r.withholdingAmount), paid: money(r.netAmountPaid),
    })],
  }[view];
  const next = page?.pagination?.nextToken || page?.nextToken || page?.nextTokenForLineItems;
  requirePo(page && !response.errors?.length && (Array.isArray(rows) || (rows == null && next)) &&
    (!next || next !== nextToken), "Incomplete Amazon response. Refresh the list.");
  return { rows: (rows ?? []).map(format), nextToken: next || null };
}

export function activityError(error, view) {
  if (error.poError) return error.message;
  if (error.code === "P2002" || error.code === "P2034") return "Submission already in progress. Check submission history.";
  const code = error.response?.status;
  const detail = String(error.response?.data?.errors?.[0]?.details ?? "");
  if (code === 400 && /payee/i.test(detail)) return "Amazon could not match vendor codes to a payee. Check the payee association in Vendor Central.";
  if (code === 400 && /no vendors resolved/i.test(detail)) return "Amazon could not resolve vendor codes for payments. Check the authorized vendor group in Vendor Central.";
  if (code === 403) return ["payments", "lines", "invoices"].includes(view)
    ? "Amazon denied access. Check Finance and Accounting access for this Vendor."
    : "Amazon denied access. Check Vendor procurement permissions.";
  if (code === 429) return "Amazon rate limit reached. Retry later.";
  if (code >= 500) return "Amazon returned a server error (" + code + "). Retry or check Vendor Central.";
  return "Could not complete this Vendor request. Check the account and retry.";
}
