import { Prisma } from "@prisma/client";
import { createHash } from "node:crypto";
import { requirePo } from "./vendorPo.js";

export const digest = data => createHash("sha256").update(JSON.stringify(data)).digest("hex");
const decimal = v => new Prisma.Decimal(v);
const money = n => ({ currencyCode: "INR", amount: decimal(n).toFixed(2) });

function field(value, name, pattern = /^[^\x00-\x1f]{1,140}$/) {
  requirePo(typeof value === "string" && pattern.test(value.trim()), "Check " + name + ".");
  return value.trim();
}

function party(id, source, tax = true, shipment = false) {
  const a = source || {};
  const address = {
    name: field(a.name, "party name"),
    addressLine1: field(a.street, "street address"),
    city: field(a.city, "city"),
    stateOrRegion: field(a.state, "state ISO code", /^[A-Z]{2}$/),
    [shipment ? "postalCode" : "postalOrZipCode"]: field(a.pin, "PIN code", /^\d{6}$/),
    countryCode: "IN",
  };
  const result = { partyId: field(id, "party ID"), address };
  if (tax) result.taxRegistrationDetails = [{
    taxRegistrationType: "GST", taxRegistrationNumber: field(a.gstin, "GSTIN", /^[A-Z0-9]{15}$/),
  }];
  return result;
}

function invoice(order, input, lines, date, id) {
  const d = order.orderDetails;
  const { addresses = {}, taxMode } = input;
  const modes = { IGST: ["IGST"], SGST: ["CGST", "SGST"], UTGST: ["CGST", "UTGST"] };
  requirePo(typeof taxMode === "string" && Object.hasOwn(modes, taxMode), "Choose the invoice tax types.");
  const totals = new Map();
  let total = decimal(0);
  const items = lines.map(({ line, identifiers, quantity, entry }) => {
    requirePo(line.netCost?.currencyCode === "INR" && Number(line.netCost.amount) > 0, "Verify the PO price.");
    const base = decimal(line.netCost.amount).mul(quantity.amount).toDecimalPlaces(2);
    total = total.add(base);
    const rates = modes[taxMode];
    const rate = decimal(field(entry.gst, "GST rate", /^\d{1,2}(\.\d{1,3})?$/)).div(rates.length);
    const taxDetails = rates.map(taxType => {
      const amount = base.mul(rate).div(100).toDecimalPlaces(2);
      total = total.add(amount);
      const key = taxType + ":" + rate;
      const sum = totals.get(key) ?? { taxType, rate, base: decimal(0), amount: decimal(0) };
      sum.base = sum.base.add(base);
      sum.amount = sum.amount.add(amount);
      totals.set(key, sum);
      return { taxType, taxRate: rate.toString(), taxableAmount: money(base), taxAmount: money(amount) };
    });
    const sequence = Number(line.itemSequenceNumber);
    requirePo(Number.isSafeInteger(sequence) && sequence > 0, "Check the PO sequence.");
    return {
      ...identifiers, itemSequenceNumber: sequence, invoicedQuantity: quantity,
      purchaseOrderNumber: order.purchaseOrderNumber, netCost: line.netCost,
      hsnCode: field(entry.hsn, "HSN", /^\d{1,8}$/), taxDetails,
    };
  });
  const expected = field(input.total, "invoice total", /^\d{1,14}(\.\d{1,2})?$/);
  requirePo(total.eq(expected), "PO cost plus line taxes equals INR " + total.toFixed(2) + ". Verify against the issued invoice.");
  return { invoices: [{
    invoiceType: "Invoice", id, date, referenceNumber: field(input.irn, "IRN", /^[0-9a-fA-F]{64}$/),
    remitToParty: party(d.sellingParty.partyId, addresses.remit || addresses.origin),
    shipFromParty: party(input.originId, addresses.origin),
    shipToParty: party(d.shipToParty?.partyId, addresses.destination, false),
    billToParty: party(d.billToParty?.partyId || d.shipToParty?.partyId, addresses.billing || addresses.destination),
    invoiceTotal: money(total), items,
    taxDetails: [...totals.values()].map(t => ({
      taxType: t.taxType, taxRate: t.rate.toString(), taxableAmount: money(t.base), taxAmount: money(t.amount),
    })),
  }] };
}

function shipment(order, input, lines, date, id) {
  const d = order.orderDetails;
  const cartonCount = Number(input.cartons);
  requirePo(Number.isSafeInteger(cartonCount) && cartonCount > 0 && cartonCount <= 100000, "Check carton count.");
  requirePo(["SmallParcel", "LessThanTruckLoad", "TruckLoad"].includes(input.mode), "Choose a shipment type.");
  requirePo(["Collect", "Prepaid"].includes(input.freight), "Choose the freight terms.");
  const shippedItems = lines.map(({ line, identifiers, quantity }) => ({
    ...identifiers, itemSequenceNumber: String(line.itemSequenceNumber), shippedQuantity: quantity,
    itemDetails: { purchaseOrderNumber: order.purchaseOrderNumber },
  }));
  return { shipmentConfirmations: [{
    shipmentIdentifier: id, shipmentConfirmationType: "Original", shipmentType: input.mode,
    shipmentStructure: "LooseAssortmentCase",
    shipmentConfirmationDate: date, shippedDate: date,
    ...(input.freight === "Collect" && { amazonReferenceNumber: field(input.arn, "Amazon reference number") }),
    sellingParty: { partyId: d.sellingParty.partyId },
    shipToParty: { partyId: field(d.shipToParty?.partyId, "ship-to code") },
    shipFromParty: party(input.originId, input.addresses?.origin, false, true),
    shipmentMeasurements: { cartonCount, palletCount: 0 },
    transportationDetails: {
      transportationMode: "Road", billOfLadingNumber: field(input.bol, "bill of lading"),
      carrierShipmentReferenceNumber: field(input.tracking, "tracking reference"),
      ...(input.scac && { carrierScac: field(input.scac, "carrier SCAC", /^[A-Z]{2,4}$/) }),
    },
    shippedItems,
  }] };
}

export function buildDocument(order, po, input) {
  requirePo(["asn", "invoice"].includes(input.kind) && input.revision === po.amazonRevision &&
    order.purchaseOrderNumber === po.poNumber, "PO changed. Load it again before submitting.");
  requirePo(["Accepted", "Partially accepted"].includes(po.amazonState), "Choose a confirmed, open PO with accepted items.");
  const id = field(input.number, "document number", /^[a-zA-Z0-9][a-zA-Z0-9/_.-]{0,49}$/);
  const stamp = Date.parse(field(input.date, "document date", /^\d{4}-\d\d-\d\dT\d\d:\d\d$/) + ":00+05:30");
  requirePo(stamp <= Date.now() && stamp >= Date.parse(order.orderDetails.purchaseOrderDate) &&
    new Date(stamp + 19800000).toISOString().slice(0, 16) === input.date, "Use an IST date between PO creation and now.");
  requirePo(Array.isArray(input.items) && input.items.length === po.items.length, "Check the PO lines.");
  const lines = [];
  const quantities = [];
  for (const [i, item] of po.items.entries()) {
    const entry = input.items[i];
    const line = order.orderDetails.items[i];
    const amount = entry?.amount;
    requirePo(entry?.sequence === item.sequence && Number.isSafeInteger(amount) && amount >= 0 &&
      amount <= item.packableQuantity, "Check accepted quantity for line " + item.sequence + ".");
    if (!amount) continue;
    const { amazonProductIdentifier, vendorProductIdentifier } = line;
    lines.push({ line, entry, identifiers: { amazonProductIdentifier, vendorProductIdentifier },
      quantity: { amount, unitOfMeasure: "Eaches" } });
    quantities.push({ sequence: item.sequence, amount, limit: item.packableQuantity });
  }
  requirePo(lines.length, "Enter at least one quantity.");
  const date = new Date(stamp).toISOString();
  const payload = input.kind === "invoice" ? invoice(order, input, lines, date, id) : shipment(order, input, lines, date, id);
  return { payload, id, quantities, review: digest([input.accountId, input.kind, po.amazonRevision, payload]) };
}
