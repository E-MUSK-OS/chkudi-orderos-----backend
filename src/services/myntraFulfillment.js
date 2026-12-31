import { randomInt } from "node:crypto";

export const code = value => String(value ?? "").trim().toUpperCase();
export const rootOf = payload => payload?.data?.order ?? payload?.data ?? payload?.order ?? payload ?? {};
export const lineCode = line => code(line?.status_code ?? line?.statusCode ?? line?.status);
export const held = item => [item?.onHold, item?.isOnHold, item?.on_hold]
  .some(value => value != null && !["FALSE", "0"].includes(code(value)));
export const needsTag = item => [item?.tagloopRequired, item?.tagLoopRequired,
  item?.isTagLoopRequired, item?.tag_loop_required].some(v => ["TRUE", "1"].includes(code(v)));
export const cancelled = value => ["CANCELLED", "CANCELED", "CN", "CA"].includes(code(value));
const packed = ["PK", "PACKED", "RTD", "READY_TO_DISPATCH"];
const ready = ["RTS", "READY_TO_SHIP"];
const shipped = ["SH", "SHIPPED", "DL", "DELIVERED"];
const confirmedStates = [...ready, ...shipped];
const work = ["WP", "WORK_IN_PROGRESS"];
const id = value => typeof value === "string" || Number.isSafeInteger(value)
  ? String(value).trim() : "";

function check(condition, message) {
  if (!condition) throw Object.assign(new Error(message), { statusCode: 409, fulfillment: true });
}

// Only return local descriptions. Partner messages can contain buyer or seller data.
const dispatchErrors = new Map([
  [2003, "Action not allowed for the current order state."],
  [2004, "Check the order lines and invoice details."],
  [2005, "Duplicate request or already packed. Check the existing packet before retrying."],
  [2006, "Invalid dispatch payload."],
  [2061, "Order line cancelled."],
  [2062, "Order line on hold."],
  [2063, "Incorrect dispatch warehouse."],
  [2064, "Check that all lines belong to one order and warehouse."],
  [2065, "Missing or invalid tax details."],
  [2066, "Invalid tax entries."],
  [2067, "Tax rules missing."],
  [2068, "Invoice number already used."],
  [3005, "Store code mismatch."],
  [8247, "Myntra has not released this order for seller processing yet."],
  [8016, "Packet is not in the required state."],
  [8370, "Invalid seller payload."],
  [8415, "No packet found for the tracking number."],
  [8419, "Invalid tracking request."],
]);

async function partnerStep(label, run) {
  try {
    return await run();
  } catch (error) {
    const { partnerCode, partnerHttp } = error;
    const context = [partnerHttp && `HTTP ${partnerHttp}`, partnerCode && `Myntra ${partnerCode}`]
      .filter(Boolean).join(", ");
    const reason = dispatchErrors.get(partnerCode) ||
      ([401, 403, 477].includes(partnerHttp) ? "Check the seller connection." :
        partnerHttp >= 500 ? "Myntra returned a server error." :
        error.name === "TimeoutError" ? "Timed out. Verify the order before retrying." :
        "Check the seller connection and current order state.");
    const uncertain = !partnerHttp || partnerHttp >= 500;
    throw Object.assign(new Error(`${label} failed${context ? " (" + context + ")" : ""}. ${reason}`), {
      fulfillment: true, statusCode: uncertain ? 502 : 409, uncertain, partnerCode,
    });
  }
}

// Serialize ingestion and transitions across workers, including first insert.
export async function lockOrder(tx, userId, sellerOrderId) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${userId}), hashtext(${sellerOrderId}))`;
}

function resolveBusinessModel(row, fresh, lines, credentials) {
  const sources = [credentials, ...lines];
  for (const payload of [fresh, row.rawPayload]) {
    const root = rootOf(payload);
    sources.push(payload, payload?.data, root, root.orderEntry);
  }
  const models = new Set(sources.flatMap(source => [source?.businessModel, source?.business_model])
    .map(code).filter(Boolean));
  check([...models].every(value => ["PPMP", "OMNI"].includes(value)),
    "Unsupported Myntra business model. Check the seller configuration.");
  check(models.size <= 1, "Myntra business models disagree. Check the order and seller configuration.");
  // The order GET can omit the model. WP and packet operations are shared
  // by both V4 flows. Never infer Omni eligibility from AP or a warehouse.
  const [model] = models;
  check(model || !lines.some(line => lineCode(line) === "AP"),
    "Myntra AP lines require a confirmed Omni business model.");
  return model;
}

export function validateOrder(row, fresh, fields, connection, stage) {
  const root = rootOf(fresh);
  const lines = fields.orderLineIds;
  check(![fresh, root].some(r => r.success === false || (r.statusType && code(r.statusType) !== "SUCCESS")),
    "Unsuccessful Myntra lookup.");
  check(fields.sellerOrderId === row.sellerOrderId && connection.account.id === row.marketplaceAccountId,
    "Myntra seller or order mismatch.");
  check(lines?.length && lines.every(Boolean), "Missing Myntra order lines.");
  const credentials = connection.connection?.credentials || {};
  const merchant = root.merchantId ?? root.merchant_id;
  check(!merchant || id(merchant) === id(connection.merchantId), "Seller identity mismatch.");
  const shipping = stage === "ship";
  const pastShipment = shipping && lines.every(line => shipped.includes(lineCode(line)));
  check(!root.cancelledOn && !root.canceledOn && !root.cancelled && !root.canceled &&
    (pastShipment || (!root.shippedOn && !root.deliveredOn)) && (shipping || !root.packedOn),
    "Order already cancelled or fulfilled.");
  const model = resolveBusinessModel(row, fresh, lines, credentials);
  const warehouse = fields.warehouse;
  check(warehouse && warehouse === row.warehouse &&
    (!root.warehouseCode || root.warehouseCode === warehouse) &&
    (!credentials.warehouseCode || credentials.warehouseCode === warehouse) &&
    (!Array.isArray(credentials.warehouseCodes) || credentials.warehouseCodes.includes(warehouse)),
    "Warehouse does not match the seller order.");
  const allowed = shipping ? [...packed, ...confirmedStates] :
    [...work, ...(model === "OMNI" && stage === "pick" ? ["AP"] : [])];
  check(!row.onHold && !held(root) && !fields.onHold, "Order is on hold.");
  for (const status of [root.status, root.orderStatus, root.status_code].filter(Boolean)) {
    check([...allowed, "OPEN", "SUCCESS", "QUEUE"].includes(code(status)), "Ineligible Myntra order status.");
  }
  check(shipping || !(fields.packetId || fields.trackingNumber || row.packetId || row.trackingNumber),
    "Order already has a packet or tracking number.");
  const seen = new Set();
  const accept = [];
  for (const line of lines) {
    const key = id(line.orderLineId);
    check(key && !["0", "NULL", "UNDEFINED"].includes(code(key)) && !seen.has(key), "Missing or duplicate Myntra order line ID.");
    seen.add(key);
    check(!held(line) && !line.cancelledOn && !line.canceledOn && !line.cancelled && !line.canceled &&
      (pastShipment || (!line.shippedOn && !line.deliveredOn)) && allowed.includes(lineCode(line)) &&
      (!line.status || allowed.includes(code(line.status))),
      "Held, cancelled or ineligible Myntra order line.");
    check((line.warehouse ?? root.warehouse ?? root.warehouseCode ?? root.storeCode ?? root.store_code) === warehouse &&
      (!line.warehouseCode || line.warehouseCode === warehouse) && (!line.sellerOrderId || id(line.sellerOrderId) === row.sellerOrderId),
      "Order line belongs to a different warehouse or seller order.");
    if (shipping) {
      check((line.packetId ?? line.packet_id ?? fields.packetId) === row.packetId &&
        (!line.trackingNumber || line.trackingNumber === row.trackingNumber), "Packet mismatch.");
    } else {
      check(!line.packedOn && !line.shippedOn && !line.packetId && !line.packet_id, "Order line already packed.");
    }
    if (lineCode(line) === "AP") accept.push({ orderLineId: key });
  }
  const previous = row.orderLineIds;
  check((!Array.isArray(previous) || !previous.length ||
    (previous.length === seen.size && previous.every(l => seen.has(id(l?.orderLineId ?? l))))) &&
    (!row.itemsCount || row.itemsCount === lines.length), "Order lines changed. Refresh before processing.");
  if (shipping) {
    check(fields.packetId === row.packetId && row.trackingNumber &&
      (!fields.trackingNumber || fields.trackingNumber === row.trackingNumber), "Missing or mismatched packet.");
    const isReady = lines.every(l => confirmedStates.includes(lineCode(l)));
    for (const value of [root.status, root.orderStatus, root.status_code, ...lines.map(l => l.status)].map(code)) {
      if (packed.includes(value) || confirmedStates.includes(value)) {
        check(confirmedStates.includes(value) === isReady, "Conflicting shipment states.");
      }
    }
    check(isReady || lines.every(l => packed.includes(lineCode(l))),
      "Mixed packet states.");
  }
  return { model, warehouse, lines, accept, alreadyReady: confirmedStates.includes(lineCode(lines[0])) };
}

function successful(response) {
  check(code(response?.statusType) === "SUCCESS" || (response?.success === true && !response.statusType),
    "Myntra did not confirm the operation.");
}

export function fulfillment({ prisma, connect, call, extract, documents }) {
  async function locked(userId, sellerOrderId, stage, action) {
    const where = { userId_sellerOrderId: { userId, sellerOrderId } };
    const saved = await prisma.myntraOrder.findUnique({ where });
    check(saved?.marketplaceAccountId, "Missing order or seller account.");
    const ctx = await partnerStep("Myntra seller connection", () => connect(userId, saved.marketplaceAccountId));
    return prisma.$transaction(async tx => {
      await lockOrder(tx, userId, sellerOrderId);
      const row = await tx.myntraOrder.findUnique({ where });
      check(row && row.marketplaceAccountId === ctx.account.id && !row.onHold && row.status !== "CANCELLED",
        "Order is missing, cancelled or on hold.");
      const path = "/partner/v4/order/" + encodeURIComponent(sellerOrderId);
      const fresh = await partnerStep(stage === "ship" ? "Post-RTD order lookup" : "Myntra order lookup",
        () => call(ctx, "GET", path));
      const fields = extract(fresh);
      if (stage !== "pick" && ["DISPATCH", "TRANSIT"].includes(row.status)) {
        check(row.packetId && fields.packetId === row.packetId && fields.sellerOrderId === sellerOrderId &&
          !fields.onHold && fields.status !== "CANCELLED", "Cannot confirm previous dispatch.");
        if (stage === "pack" || row.status === "TRANSIT") {
          validateOrder(row, fresh, fields, ctx, "ship");
          return { ...row, resumed: true };
        }
      }
      const plan = validateOrder(row, fresh, fields, ctx, stage);
      return action({ tx, row, ctx, path, plan, fields, root: rootOf(fresh) });
    }, { timeout: stage === "ship" ? 40000 : 30000 });
  }

  async function batch(ids, run) {
    check(Array.isArray(ids) && ids.length && ids.every(v => id(v)), "Select valid Myntra orders.");
    const results = [], failures = [];
    let firstFailureStatus;
    for (const sellerOrderId of new Set(ids.map(id))) {
      try {
        results.push(await run(sellerOrderId));
      } catch (error) {
        firstFailureStatus ??= error.statusCode === 502 ? 502 : 409;
        const dbCode = /^P[0-9]{4}$/.test(error.code) ? ` (${error.code})` : "";
        failures.push({ sellerOrderId, message: error.fulfillment ? error.message :
          `Order processing failed locally${dbCode}. Verify the order and TagLoop before retrying.` });
      }
    }
    if (!results.length) throw Object.assign(new Error(failures[0].message), { statusCode: firstFailureStatus, fulfillment: true });
    return { results, failures };
  }

  async function pick(userId, ids, direct = null) {
    const groups = new Map();
    const { results, failures } = await batch(ids, async sellerOrderId => {
      const result = await locked(userId, sellerOrderId, "pick", async ({ tx, row, ctx, path, plan, fields }) => {
        check(["OPEN", "PRIORITY", "PICKING"].includes(row.status), "Order cannot move to picking.");
        if (direct) {
          check(plan.model === "OMNI" && (!direct.warehouse || direct.warehouse === plan.warehouse) &&
            (!direct.marketplaceAccountId || direct.marketplaceAccountId === row.marketplaceAccountId),
            "Accept requires the owning Omni account and warehouse.");
          const requested = direct.orderLineEntries?.map(l => id(l.orderLineId)) || [];
          check(!requested.length || (requested.length === plan.accept.length &&
            plan.accept.every(l => requested.includes(l.orderLineId))), "Accept selection does not match eligible lines.");
        }
        if (row.picklistId) {
          check(row.status === "PICKING", "Inconsistent picklist status.");
          return row;
        }
        if (plan.accept.length) {
          const response = await partnerStep("Myntra Accept", () => call(ctx, "PUT", path + "/accept", {
            warehouse: plan.warehouse, eventTime: new Date().toISOString().replace("T", " ").slice(0, 19),
            orderLineEntries: plan.accept,
          }));
          successful(response);
          const accepted = await partnerStep("Post-Accept order lookup", () => call(ctx, "GET", path));
          const confirmed = validateOrder({ ...row, orderLineIds: plan.lines }, accepted, extract(accepted), ctx, "pack");
          check(!confirmed.model || confirmed.model === plan.model, "Business model changed after Accept.");
          plan.lines = confirmed.lines;
        }
        const group = JSON.stringify([row.marketplaceAccountId, plan.warehouse]);
        const current = groups.get(group);
        const qty = fields.quantity;
        check(Number.isSafeInteger(qty) && qty > 0, "Invalid order quantity.");
        const list = current && current.orderCount < 100
          ? await tx.myntraPicklist.update({ where: { picklistId: current.picklistId },
              data: { orderCount: { increment: 1 }, totalQuantity: { increment: qty }, type: "Single+Multi" } })
          : await tx.myntraPicklist.create({ data: { userId, picklistId: "OP" + randomInt(10000000, 100000000),
              status: "PICK_INITIATED", orderCount: 1, totalQuantity: qty, type: qty > 1 ? "Multi" : "Single" } });
        const updated = await tx.myntraOrder.update({ where: { id: row.id, status: row.status, picklistId: null, onHold: false },
          data: { status: "PICKING", picklistId: list.picklistId, orderLineIds: plan.lines, quantity: qty,
            ...(plan.model ? { rawPayload: { ...row.rawPayload, businessModel: plan.model } } : {}) } });
        return { ...updated, group, list };
      });
      if (result.list) groups.set(result.group, result.list);
      return [sellerOrderId, result.picklistId];
    });
    return { status: "PICKING", updatedCount: results.length, picklistAssignments: Object.fromEntries(results), failures };
  }

  async function pack(userId, sellerOrderId, { tagLoopId, sellerInvoice, orderLineEntries, warehouse, marketplaceAccountId }) {
    return locked(userId, sellerOrderId, "pack", async ({ tx, row, ctx, plan, root }) => {
      check(row.status === "PICKING" && row.picklistId, "Generate a picklist before dispatch.");
      check((!warehouse || warehouse === plan.warehouse) && (!marketplaceAccountId || marketplaceAccountId === row.marketplaceAccountId),
        "Dispatch account or warehouse mismatch.");
      const tagged = plan.lines.filter(l => needsTag(l) || needsTag(root) ||
        needsTag(row.rawPayload) || needsTag(rootOf(row.rawPayload)) ||
        needsTag(row.orderLineIds?.find?.(saved => id(saved.orderLineId) === id(l.orderLineId))));
      const tags = [];
      if (orderLineEntries) {
        check(orderLineEntries.length === plan.lines.length && plan.lines.every(l =>
          orderLineEntries.some(e => id(e.orderLineId) === id(l.orderLineId))), "Dispatch requires the complete order.");
      }
      if (tagged.length) {
        check(tagLoopId || orderLineEntries, "Select a TagLoop before dispatch.");
        const requested = orderLineEntries && tagged.map(l =>
          id(orderLineEntries.find(e => id(e.orderLineId) === id(l.orderLineId)).tagLoopId));
        const available = await tx.tag.findMany({ where: { userId, status: "AVAILABLE",
          ...(requested ? { tagNumber: { in: requested } } : { loopId: String(tagLoopId) }) },
          orderBy: { tagNumber: "asc" }, take: tagged.length });
        check(available.length === tagged.length, "Not enough available tags.");
        tags.push(...(requested || available.map(t => t.tagNumber)));
        const claimed = await tx.tag.updateMany({ where: { userId, status: "AVAILABLE", tagNumber: { in: tags } },
          data: { status: "USED", usedAt: new Date(), orderId: sellerOrderId } });
        check(claimed.count === tags.length, "Tag already assigned.");
      }
      check(!sellerInvoice || plan.lines.length === 1, "Supply invoice amounts per line for multi-line orders.");
      const invoiced = orderLineEntries?.filter(e => e.invoiceNumber || e.invoiceDate || e.taxEntries || e.unitTotalAmount != null);
      check(!invoiced?.length || (invoiced.length === plan.lines.length && invoiced.every(e => e.invoiceNumber)),
        "Supply a complete seller invoice for every line.");
      const entries = plan.lines.map(l => {
        const input = orderLineEntries?.find(e => id(e.orderLineId) === id(l.orderLineId));
        const invoice = sellerInvoice || (input?.invoiceNumber ? input : null);
        if (invoice) check(invoice.invoiceNumber && invoice.invoiceDate && Number.isFinite(invoice.unitTotalAmount) &&
          Array.isArray(invoice.taxEntries) && invoice.taxEntries.length &&
          invoice.taxEntries.every(t => t?.taxType && [t.taxRate, t.unitTaxAmount, t.unitTaxableAmount].every(Number.isFinite)),
          "Incomplete seller invoice.");
        return { sellerOrderId, orderLineId: id(l.orderLineId),
          ...(tagged.includes(l) ? { tagLoopId: tags[tagged.indexOf(l)] } : {}),
          ...(input?.packageBarcode ? { packageBarcode: input.packageBarcode } : {}),
          ...(invoice ? { invoiceNumber: invoice.invoiceNumber, invoiceDate: invoice.invoiceDate,
            unitTotalAmount: invoice.unitTotalAmount, taxEntries: invoice.taxEntries } : {}) };
      });
      // Validate warehouse ownership for both models, but omit the Omni store
      // field for confirmed PPMP. Keep the prior wire format for untyped orders.
      const response = await partnerStep("Ready to Dispatch (RTD)", () =>
        call(ctx, "PUT", "/partner/v4/order/readyToDispatch/", {
          ...(plan.model === "PPMP" ? {} : { warehouse: plan.warehouse }),
          orderLineEntries: entries,
        }));
      successful(response);
      const { packetId, trackingNumber } = extract(response);
      check(packetId && trackingNumber, "Myntra did not confirm packet and tracking details.");
      return tx.myntraOrder.update({ where: { id: row.id, status: "PICKING", onHold: false },
        data: { status: "DISPATCH", packetId, trackingNumber, rawPayload: { ...row.rawPayload,
          ...(tags.length ? { assignedTags: tags, assignedTag: tags.join(", "), assignedTagLoopId: tagLoopId ?? null } : {}) } } });
    });
  }

  async function packetReady(ctx, row, lines) {
    const packet = await partnerStep("Myntra packet verification", () =>
      call(ctx, "GET", "/partner/v4/packet/" + encodeURIComponent(row.packetId)));
    const fields = extract(packet);
    const state = code(rootOf(packet).status);
    check(fields.trackingNumber === row.trackingNumber &&
      (packed.includes(state) || confirmedStates.includes(state)), "Unable to confirm the packet state or tracking number.");
    // Compare the packet with the fresh order as well as the stored shipment.
    return validateOrder({ ...row, orderLineIds: lines }, packet, fields, ctx, "ship").alreadyReady;
  }

  async function ship(userId, sellerOrderId, resumed = true, verifyOnly = false) {
    return locked(userId, sellerOrderId, "ship", async ({ tx, row, ctx, plan }) => {
      check(row.status === "DISPATCH", "Complete RTD before Ready to Ship.");
      const verified = plan.alreadyReady || (resumed && await packetReady(ctx, row, plan.lines));
      if (verifyOnly && !verified) return row;
      if (!verified) {
        try {
          successful(await partnerStep("Ready to Ship (RTS)", () =>
            call(ctx, "PUT", "/partner/v4/trackingNumber/" + encodeURIComponent(row.trackingNumber) + "/readyToShip")));
        } catch (error) {
          // The PUT may have succeeded even if its response was lost. Never replay it here.
          if (!error.uncertain && error.partnerCode !== 8016) throw error;
          let readyNow;
          try {
            readyNow = await packetReady(ctx, row, plan.lines);
          } catch {
            error.message += " RTD is saved. Packet verification failed. Check Myntra before retrying.";
            throw error;
          }
          if (!readyNow) {
            error.message += " RTD is saved. Packet still packed. Retry later without assigning another tag.";
            throw error;
          }
        }
      }
      return tx.myntraOrder.update({ where: { id: row.id, status: "DISPATCH", onHold: false }, data: { status: "TRANSIT" } });
    });
  }

  async function process(userId, options) {
    check(!options.sellerInvoice || options.sellerOrderIds?.length === 1, "Submit seller invoices one order at a time.");
    const { results, failures } = await batch(options.sellerOrderIds, async sellerOrderId => {
      const packet = await pack(userId, sellerOrderId, options);
      const row = await ship(userId, sellerOrderId, Boolean(packet.resumed));
      return documents(row);
    });
    return { processedOrders: results, processedCount: results.length, failures };
  }
  // Separate packet preparation and status checks from the explicit RTS command.
  // A check must never create a packet, claim tags or send a partner PUT.
  async function packets(userId, { action, sellerOrderIds, tagLoopId }) {
    check(action === "CHECK" || action === "PREPARE", "Choose CHECK or PREPARE.");
    const { results, failures } = await batch(sellerOrderIds, async sellerOrderId => {
      const row = action === "CHECK"
        ? await ship(userId, sellerOrderId, true, true)
        : await pack(userId, sellerOrderId, { tagLoopId });
      return { sellerOrderId, status: row.status, packetId: row.packetId,
        trackingNumber: row.trackingNumber, assignedTag: row.rawPayload?.assignedTag ?? null };
    });
    return { orders: results, failures };
  }
  return { pick, pack, ship, process, batch, packets };
}
