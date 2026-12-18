import { amazonRead } from "./vendorOrders.js";

const key = (v) =>
  String(v ?? "")
    .trim()
    .toUpperCase();
const day = 86400000;

export async function attachStatuses(token, orders, { from, to, number }, read = amazonRead) {
  if (!orders.length) return;
  const statuses = new Map();
  async function page(params) {
    const seen = new Set();
    do {
      const result = await read(token, "/vendor/orders/v1/purchaseOrdersStatus", { ...params });
      if (!result?.payload || result.errors?.length) throw Error("Incomplete Amazon PO status");
      for (const status of result.payload.ordersStatus ?? [])
        statuses.set(key(status.purchaseOrderNumber), status);
      const next = result.payload.pagination?.nextToken;
      if (next && (seen.has(next) || seen.size >= 100)) throw Error("Invalid Amazon status pagination");
      seen.add(next);
      params.nextToken = next;
    } while (params.nextToken);
  }
  if (number) await page({ purchaseOrderNumber: number });
  else {
    const end = Math.min(Date.now(), Date.parse(to + "T00:00:00+05:30") + day);
    for (let start = Date.parse(from + "T00:00:00+05:30"); start < end; start += 7 * day) {
      await page({
        limit: 100,
        createdAfter: new Date(start).toISOString(),
        createdBefore: new Date(Math.min(start + 7 * day, end)).toISOString(),
      });
    }
  }
  for (const po of orders) po.vendorStatus = statuses.get(key(po.purchaseOrderNumber)) ?? null;
}

function pieces(q, pack) {
  if (!q || !Number.isSafeInteger(q.amount) || q.amount < 0) return null;
  if (!q.amount) return 0;
  if (key(q.unitOfMeasure) === "EACHES") return q.amount;
  if (key(q.unitOfMeasure) === "CASES" && (q.unitSize ?? pack) === pack) return q.amount * pack;
  return null;
}

export function applyStatus(order, items) {
  const status = order.vendorStatus;
  const state = key(order.purchaseOrderState);
  const closed = state === "CLOSED" || key(status?.purchaseOrderStatus) === "CLOSED";
  const cancelled =
    state.includes("CANCEL") ||
    order.orderDetails.items.some((i) => i.isCancelled || i.orderedQuantity.amount === 0);
  const byLine = new Map((status?.itemStatus ?? []).map((i) => [key(i.itemSequenceNumber), i]));
  let valid =
    !!status &&
    key(status.sellingParty?.partyId) === key(order.orderDetails.sellingParty.partyId) &&
    byLine.size === items.length &&
    status.itemStatus.length === items.length;
  let pending = 0,
    accepted = 0,
    rejected = 0;
  for (const [idx, item] of items.entries()) {
    const line = order.orderDetails.items[idx];
    const seq = key(line.itemSequenceNumber);
    const remote = byLine.get(seq);
    byLine.delete(seq);
    const ack = remote?.acknowledgementStatus;
    const size = item.rawData["Pack size"];
    const confirmation = key(ack?.confirmationStatus);
    const unconfirmed = confirmation === "UNCONFIRMED";
    const a =
      !ack?.acceptedQuantity && (unconfirmed || confirmation === "REJECTED")
        ? 0
        : pieces(ack?.acceptedQuantity, size);
    const r =
      !ack?.rejectedQuantity && (unconfirmed || confirmation === "ACCEPTED")
        ? 0
        : pieces(ack?.rejectedQuantity, size);
    const ordered = remote?.orderedQuantity?.orderedQuantity;
    if (
      !seq ||
      !remote ||
      (remote.buyerProductIdentifier && item.asin && key(remote.buyerProductIdentifier) !== key(item.asin)) ||
      (remote.vendorProductIdentifier &&
        line.vendorProductIdentifier &&
        key(remote.vendorProductIdentifier) !== key(line.vendorProductIdentifier)) ||
      !["ACCEPTED", "PARTIALLY_ACCEPTED", "REJECTED", "UNCONFIRMED"].includes(confirmation) ||
      (confirmation === "REJECTED" && a !== 0) ||
      (confirmation === "ACCEPTED" && r !== 0) ||
      (ordered && pieces(ordered, size) !== item.quantity) ||
      a === null ||
      r === null ||
      (unconfirmed ? a + r !== 0 : a + r !== item.quantity)
    )
      valid = false;
    if (unconfirmed) pending++;
    accepted += a;
    rejected += r;
    item.acceptedQuantity = a;
    item.rejectedQuantity = r;
  }
  const label = cancelled
    ? "Cancelled"
    : closed
      ? "Closed"
      : !valid
        ? "Status unavailable"
        : pending === items.length && state === "NEW"
          ? "Pending acceptance"
          : pending
            ? "Review required"
            : !accepted
              ? "Rejected"
              : !rejected
                ? "Accepted"
                : "Partially accepted";
  for (const item of items) {
    if (!valid) item.acceptedQuantity = item.rejectedQuantity = null;
    item.packableQuantity = ["Accepted", "Partially accepted"].includes(label) ? item.acceptedQuantity : 0;
    Object.assign(item.rawData, {
      "Accepted quantity": item.acceptedQuantity ?? "—",
      "Rejected quantity": item.rejectedQuantity ?? "—",
    });
  }
  return label;
}
