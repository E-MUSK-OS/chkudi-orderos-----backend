import { fulfillment, lockOrder, code, lineCode, rootOf, held, needsTag, cancelled } from "./myntraFulfillment.js";
import prisma from "../config/prisma.js";
import { getIO } from "../socket/socket.js";
import {
  getValidMyntraConnection,
  refreshMyntraToken,
} from "./marketplaceAccount.service.js";
import { syncOrderStockFromDefaultWarehouse } from "./omnichannelInventory.service.js";

function getMyntraWebhookBaseUrl() {
  const liveUrl = (
    process.env.BACKEND_PUBLIC_URL ||
    process.env.BACKEND_URL ||
    ""
  ).replace(/\/+$/, "");
  const localUrl = `http://localhost:${process.env.PORT || 5000}`;
  if (process.env.NODE_ENV === "development") {
    return localUrl;
  }
  return liveUrl || localUrl;
}

function isOrderTagLoopRequired(rawPayload) {
  const root = rootOf(rawPayload);
  return needsTag(rawPayload) || needsTag(root) ||
    (root.orderLineEntries ?? root.orderLines ?? root.items ?? []).some?.(needsTag) === true;
}

function mapMyntraStatusToUi(root, lines, onHold) {
  const statuses = [code(root.status), code(root.orderStatus), code(root.status_code)];
  if (statuses.some(cancelled) || (lines.length && lines.every(l => cancelled(lineCode(l)) || l?.cancelledOn))) return "CANCELLED";
  if (onHold) return "PRIORITY";
  const shipped = ["SHIPPED", "TRANSIT", "IN_TRANSIT", "DELIVERED", "SH", "DL", "RTS", "READY_TO_SHIP"];
  if (statuses.some(v => shipped.includes(v)) || (lines.length && lines.every(l => shipped.includes(lineCode(l))))) return "TRANSIT";
  return statuses.includes("PRIORITY") ? "PRIORITY" : "OPEN";
}

function extractOrderFields(payload) {
  const root = rootOf(payload);
  const sellerOrderId = String(
    root.sellerOrderId ||
    root.orderId ||
    root.order_id ||
    root.storeOrderId ||
    ""
  ).trim();

  const lines = Array.isArray(root.orderLineEntries)
    ? root.orderLineEntries
    : Array.isArray(root.orderLines)
      ? root.orderLines
      : Array.isArray(root.items)
        ? root.items
        : [];

  const lineWithPacket = lines.find((l) => l?.packetId || l?.packet_id);
  const packetId =
    String(
      root.packetId ||
      root.packet_id ||
      root.sellerPacketId ||
      root.packetDetails?.packetId ||
      root.packets?.[0]?.packetId ||
      root.packets?.[0]?.packet_id ||
      lineWithPacket?.packetId ||
      lineWithPacket?.packet_id ||
      ""
    ).trim() || null;

  const lineWithTracking = lines.find(
    (l) => l?.trackingNumber || l?.tracking_number || l?.awb
  );
  const trackingNumber =
    String(
      root.trackingNumber ||
      root.tracking_number ||
      root.awb ||
      root.packetDetails?.trackingNumber ||
      root.packets?.[0]?.trackingNumber ||
      root.packets?.[0]?.tracking_number ||
      lineWithTracking?.trackingNumber ||
      lineWithTracking?.tracking_number ||
      lineWithTracking?.awb ||
      ""
    ).trim() || null;

  const warehouse =
    String(
      root.warehouse ||
        root.warehouseCode ||
        root.store_code ||
        root.storeCode ||
        root.store ||
        lines[0]?.warehouse ||
        ""
    ).trim() || null;

  const skuList = [];
  let totalQty = 0;
  for (const line of lines) {
    const sku = String(
      line?.skuCode ||
        line?.sellerSkuCode ||
        line?.myntraSkuCode ||
        line?.sku ||
        line?.sellerSku ||
        line?.itemSku ||
        ""
    ).trim();
    if (sku) skuList.push(sku);
    const qty = Number(line?.quantity ?? line?.qty ?? 1);
    totalQty += Number.isFinite(qty) && qty > 0 ? qty : 1;
  }

  if (skuList.length === 0 && Array.isArray(root.skus)) {
    for (const s of root.skus) {
      if (s) skuList.push(String(s).trim());
    }
    if (totalQty === 0) totalQty = root.skus.length || 1;
  }

  const singleSku = String(root.sku || root.sellerSku || "").trim();
  if (skuList.length === 0 && singleSku) {
    skuList.push(singleSku);
  }

  const onHold = held(root) || lines.some(held) || ["ON_HOLD", "ONHOLD"].includes(code(root.status));
  const status = mapMyntraStatusToUi(root, lines, onHold);

  const rawDate = root.orderedOn || root.orderDate || root.createdAt || root.eventTime;
  const parsedDate = rawDate ? new Date(rawDate) : new Date();
  const orderedOn = Number.isNaN(parsedDate.getTime()) ? new Date() : parsedDate;

  return {
    sellerOrderId,
    packetId,
    trackingNumber,
    warehouse,
    sku: skuList.join(", ") || "—",
    orderLineIds: lines.length > 0 ? lines : null,
    itemsCount: lines.length || skuList.length || 1,
    quantity: totalQty || 1,
    status,
    onHold,
    orderedOn,
  };
}

async function callMyntraPartnerApi(
  connCtx,
  method,
  endpointPath,
  body = undefined,
  extraHeaders = {}
) {
  const buildHeaders = (token) => ({
    ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
    access_token: token,
    "x-partner-store": "MYNTRA",
    ...(connCtx.mockingPartnerName
      ? { "mocking-partner-name": connCtx.mockingPartnerName }
      : {}),
    ...extraHeaders,
  });

  const url = `${connCtx.gateway}${endpointPath}`;
  const orderCall = /^\/partner\/v4\/(order|trackingNumber|packet)\//.test(endpointPath);
  let res = await fetch(url, {
    method,
    signal: orderCall ? AbortSignal.timeout(8000) : undefined,
    headers: buildHeaders(connCtx.accessToken),
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });

  if ((res.status === 401 || res.status === 477) && connCtx.refreshToken) {
    const newToken = await refreshMyntraToken(connCtx);
    connCtx.accessToken = newToken;
    res = await fetch(url, {
      method,
      signal: orderCall ? AbortSignal.timeout(8000) : undefined,
      headers: buildHeaders(newToken),
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
  }

  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }

  if (!res.ok || json?.success === false || ["ERROR", "FAILED", "FAILURE"].includes(code(json?.statusType))) {
    const upstreamDetail = String(
      json?.message ||
        json?.errorMessage ||
        json?.statusMessage ||
        json?.error ||
        (text && !text.trim().startsWith("<") ? text.trim().slice(0, 240) : "")
    ).trim();
    console.error("[Myntra Partner API]", method, endpointPath, "HTTP", res.status, text?.slice(0, 500));
    const err = new Error(
      `Myntra API request failed (HTTP ${res.status})${upstreamDetail ? `: ${upstreamDetail}` : "."}`
    );
    err.partnerHttp = res.status;
    if (upstreamDetail) err.partnerMessage = upstreamDetail;
    if (/^\d{4}$/.test(String(json?.statusCode))) err.partnerCode = Number(json.statusCode);
    err.statusCode = res.status >= 400 && res.status < 500 ? res.status : 502;
    throw err;
  }

  return json ?? { raw: text };
}

async function callMyntraPartnerApiRaw(connCtx, method, endpointPath, body = undefined) {
  const buildHeaders = (token) => ({
    ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
    access_token: token,
    "x-partner-store": "MYNTRA",
    ...(connCtx.mockingPartnerName
      ? { "mocking-partner-name": connCtx.mockingPartnerName }
      : {}),
  });

  const url = `${connCtx.gateway}${endpointPath}`;
  let res = null;
  let buffer = null;
  let contentType = "application/octet-stream";

  for (let attempt = 0; attempt < 3; attempt++) {
    res = await fetch(url, {
      method,
      signal: AbortSignal.timeout(8000),
      headers: buildHeaders(connCtx.accessToken),
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });

    if ((res.status === 401 || res.status === 477) && connCtx.refreshToken) {
      const newToken = await refreshMyntraToken(connCtx);
      connCtx.accessToken = newToken;
      res = await fetch(url, {
        method,
        signal: AbortSignal.timeout(8000),
        headers: buildHeaders(newToken),
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      });
    }

    contentType = res.headers.get("content-type") || "application/octet-stream";
    const arrayBuffer = await res.arrayBuffer();
    buffer = Buffer.from(arrayBuffer);

    const isPdfBytes = buffer.indexOf("%PDF-") >= 0;
    const errText = isPdfBytes ? "" : buffer.toString("utf8").slice(0, 200);
    const isJsonError =
      !isPdfBytes &&
      /"statusType"\s*:\s*"ERROR"|Error while processing request|Invalid Packet Id/i.test(
        errText
      );

    if (res.ok && !isJsonError) break;
    const isTransientDocErr =
      res.status >= 500 ||
      isJsonError ||
      /Error while processing request|Invalid Packet Id/i.test(errText);
    if (attempt < 2 && isTransientDocErr) {
      await new Promise((r) => setTimeout(r, 350));
      continue;
    }
    if (!res.ok) {
      throw new Error(`Myntra document error (${res.status})`);
    }
    break;
  }

  const pdfStart = buffer.indexOf("%PDF-");
  if (pdfStart >= 0) {
    const eofIdx = buffer.lastIndexOf("%%EOF");
    const pdfBuffer =
      eofIdx > pdfStart
        ? buffer.subarray(pdfStart, eofIdx + 5)
        : buffer.subarray(pdfStart);
    return {
      contentType: "application/pdf",
      base64: pdfBuffer.toString("base64"),
    };
  }

  if (contentType.includes("application/json") || contentType.includes("text/")) {
    const text = buffer.toString("utf8");
    try {
      const json = JSON.parse(text);
      const possibleBase64 =
        json?.data?.pdf ||
        json?.pdf ||
        json?.document ||
        json?.base64 ||
        json?.data?.document ||
        null;
      if (typeof possibleBase64 === "string" && possibleBase64.length > 50) {
        return { contentType: "application/pdf", base64: possibleBase64, json };
      }
      return { contentType, base64: null, json };
    } catch {
      return { contentType, base64: null, text };
    }
  }

  return {
    contentType,
    base64: buffer.toString("base64"),
  };
}

const IN_FLIGHT_ORDER_LOCKS = new Map();

export const upsertMyntraOrderFromPayload = async (
  userId,
  marketplaceAccountId,
  payload,
  eventName = null
) => {
  const fields = extractOrderFields(payload);
  if (!fields.sellerOrderId) {
    throw new Error("Myntra order payload is missing sellerOrderId.");
  }

  const lockKey = `${userId}:${fields.sellerOrderId}`;
  const prevLock = IN_FLIGHT_ORDER_LOCKS.get(lockKey) || Promise.resolve();
  let releaseLock;
  const currentLock = new Promise((resolve) => {
    releaseLock = resolve;
  });
  IN_FLIGHT_ORDER_LOCKS.set(lockKey, currentLock);

  await prevLock;
  try {
    return await upsertMyntraOrderFromPayloadLocked(
      userId,
      marketplaceAccountId,
      payload,
      fields,
      eventName
    );
  } finally {
    releaseLock();
    if (IN_FLIGHT_ORDER_LOCKS.get(lockKey) === currentLock) {
      IN_FLIGHT_ORDER_LOCKS.delete(lockKey);
    }
  }
};

const upsertMyntraOrderFromPayloadLocked = async (
  userId,
  marketplaceAccountId,
  payload,
  fields,
  eventName = null
) => {

  const { record, stockMode } = await prisma.$transaction(async tx => {
    await lockOrder(tx, userId, fields.sellerOrderId);
    const existingRow = await tx.myntraOrder.findUnique({
      where: {
        userId_sellerOrderId: {
          userId,
          sellerOrderId: fields.sellerOrderId,
        },
      },
      select: {
        marketplaceAccountId: true,
        picklistId: true,
        status: true,
        onHold: true,
        warehouse: true,
        packetId: true,
        trackingNumber: true,
        sku: true,
        itemsCount: true,
        quantity: true,
        orderLineIds: true,
        rawPayload: true,
      },
    });

    if (existingRow?.marketplaceAccountId && existingRow.marketplaceAccountId !== marketplaceAccountId) {
      throw new Error("Order belongs to another Myntra account.");
    }
    const existingRaw =
      existingRow?.rawPayload && typeof existingRow.rawPayload === "object"
        ? existingRow.rawPayload
        : {};
    const incomingRaw =
      payload && typeof payload === "object" ? payload : {};
    const wasStockSynced = existingRaw.omnichannelStockSynced === true;
    const mergedRawPayload = {
      ...existingRaw,
      ...incomingRaw,
      omnichannelStockSynced: wasStockSynced,
      ...(existingRaw.businessModel || rootOf(payload).businessModel
        ? { businessModel: existingRaw.businessModel || rootOf(payload).businessModel } : {}),
      ...(existingRaw.assignedTag && !incomingRaw.assignedTag
        ? { assignedTag: existingRaw.assignedTag }
        : {}),
      ...(Array.isArray(existingRaw.assignedTags) &&
      !Array.isArray(incomingRaw.assignedTags)
        ? { assignedTags: existingRaw.assignedTags }
        : {}),
      ...(existingRaw.assignedTagLoopId && !incomingRaw.assignedTagLoopId
        ? { assignedTagLoopId: existingRaw.assignedTagLoopId }
        : {}),
      ...(typeof existingRaw.tagLoopRequired === "boolean" &&
      typeof incomingRaw.tagLoopRequired !== "boolean"
        ? { tagLoopRequired: existingRaw.tagLoopRequired }
        : {}),
    };

    let resolvedStatus = fields.status;
    if (existingRow && (existingRow.status === "CANCELLED" ||
        (fields.status !== "CANCELLED" && fields.status !== "TRANSIT" &&
          ["PICKING", "DISPATCH", "TRANSIT"].includes(existingRow.status)))) {
      resolvedStatus = existingRow.status;
    }
    const root = rootOf(payload);
    if (eventName === "item-cancellation" && existingRow?.itemsCount > 1 &&
        (fields.orderLineIds?.length !== existingRow.itemsCount || !fields.orderLineIds.every(l => cancelled(lineCode(l))))) {
      // An item event cannot cancel or restore stock for the whole order.
      resolvedStatus = existingRow.status;
      fields.onHold = true;
    }
    if (existingRow?.picklistId && fields.orderLineIds &&
        fields.orderLineIds.length !== existingRow.itemsCount) fields.onHold = true;
    const explicitHold = root.onHold != null || root.on_hold != null || root.isOnHold != null ||
      fields.orderLineIds?.every(l => l?.onHold != null);
    const hasNewLines =
      Array.isArray(fields.orderLineIds) && fields.orderLineIds.length > 0;

    const record = await tx.myntraOrder.upsert({
      where: {
        userId_sellerOrderId: {
          userId,
          sellerOrderId: fields.sellerOrderId,
        },
      },
      update: {
        ...(marketplaceAccountId ? { marketplaceAccountId } : {}),
        ...(fields.packetId && !existingRow?.packetId ? { packetId: fields.packetId } : {}),
        ...(fields.trackingNumber && !existingRow?.trackingNumber ? { trackingNumber: fields.trackingNumber } : {}),
        ...(!existingRow?.warehouse && fields.warehouse ? { warehouse: fields.warehouse } : {}),
        ...(hasNewLines && !existingRow?.picklistId && fields.itemsCount >= (existingRow?.itemsCount || 0) ? {
          orderLineIds: fields.orderLineIds, itemsCount: fields.itemsCount, quantity: fields.quantity,
          ...(fields.sku !== "—" ? { sku: fields.sku } : {}),
        } : {}),
        status: resolvedStatus,
        ...(explicitHold || fields.onHold ? { onHold: fields.onHold } : {}),
        rawPayload: mergedRawPayload,
        ...(eventName ? { lastWebhookEvent: eventName } : {}),
      },
      create: {
        userId,
        marketplaceAccountId: marketplaceAccountId || null,
        sellerOrderId: fields.sellerOrderId,
        packetId: fields.packetId,
        trackingNumber: fields.trackingNumber,
        warehouse: fields.warehouse,
        sku: fields.sku,
        orderLineIds: fields.orderLineIds,
        itemsCount: fields.itemsCount,
        quantity: fields.quantity,
        status: fields.status,
        onHold: fields.onHold,
        orderedOn: fields.orderedOn,
        rawPayload: mergedRawPayload,
        lastWebhookEvent: eventName,
      },
    });

    let stockMode = null;
    const recent = Date.now() - new Date(record.createdAt).getTime() <= 600000;
    if (record.sku && record.sku !== "—") {
      if (!wasStockSynced && ["OPEN", "PRIORITY", "PICKING"].includes(record.status) &&
          !record.packetId && (!existingRow || !existingRow.sku || recent)) stockMode = "DEDUCT";
      if (wasStockSynced && record.status === "CANCELLED" && existingRow?.status !== "CANCELLED") stockMode = "RESTORE";
    }
    if (stockMode) {
      const rawPayload = { ...mergedRawPayload, omnichannelStockSynced: stockMode === "DEDUCT" };
      await tx.myntraOrder.update({ where: { id: record.id }, data: { rawPayload } });
      record.rawPayload = rawPayload;
    }
    return { record, stockMode };
  });

  if (stockMode) {
    const skuParts = String(record.sku)
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const totalQty = Math.max(1, Number(record.quantity) || skuParts.length || 1);
    const perSkuQty = Math.max(1, Math.floor(totalQty / Math.max(1, skuParts.length)));
    const orderItems = skuParts.map((sku, index) => ({
      sku, quantity: record.orderLineIds?.length === skuParts.length
        ? Math.max(1, Number(record.orderLineIds[index]?.quantity ?? record.orderLineIds[index]?.qty) || 1)
        : perSkuQty,
    }));

    try {
      await syncOrderStockFromDefaultWarehouse({ userId, items: orderItems, mode: stockMode });
    } catch {
      console.warn("[Omnichannel] Myntra inventory sync requires reconciliation.");
    }
  }

  return record;
};

async function orderConnection(userId, filter, accountId) {
  const rows = await prisma.myntraOrder.findMany({ where: { userId, ...filter }, select: { marketplaceAccountId: true } });
  const owners = new Set(rows.map(r => r.marketplaceAccountId));
  if (owners.size > 1 || owners.has(null) || (accountId && rows.length && !owners.has(accountId))) {
    throw new Error("Ambiguous or incorrect Myntra seller account.");
  }
  let owner = rows[0]?.marketplaceAccountId || accountId;
  if (!owner) {
    const accounts = await prisma.marketplaceAccount.findMany({
      where: { userId, isActive: true, connectionStatus: "CONNECTED", marketplace: { marketplaceCode: "MYNTRA" } },
      select: { id: true }, take: 2,
    });
    if (accounts.length !== 1) throw new Error("Select a connected Myntra seller account.");
    owner = accounts[0].id;
  }
  return getValidMyntraConnection(userId, owner);
}

export const fetchMyntraOrderByIdService = async (
  userId,
  sellerOrderId,
  marketplaceAccountId = null
) => {
  const cleanId = String(sellerOrderId || "").trim();
  if (!cleanId) {
    throw new Error("sellerOrderId is required.");
  }

  const connCtx = await orderConnection(userId, { sellerOrderId: cleanId }, marketplaceAccountId);
  const data = await callMyntraPartnerApi(
    connCtx,
    "GET",
    `/partner/v4/order/${encodeURIComponent(cleanId)}`
  );

  if (extractOrderFields(data).sellerOrderId !== cleanId) throw new Error("Myntra order mismatch.");
  const payload = data;
  return upsertMyntraOrderFromPayload(
    userId,
    connCtx.account.id,
    payload,
    "FETCH_BY_ORDER_ID"
  );
};

export const fetchMyntraOrderByPacketIdService = async (
  userId,
  packetId,
  marketplaceAccountId = null
) => {
  const cleanPacket = String(packetId || "").trim();
  if (!cleanPacket) {
    throw new Error("packetId is required.");
  }

  const connCtx = await orderConnection(userId, { packetId: cleanPacket }, marketplaceAccountId);
  const data = await callMyntraPartnerApi(
    connCtx,
    "GET",
    `/partner/v4/packet/${encodeURIComponent(cleanPacket)}`
  );

  if (extractOrderFields(data).packetId !== cleanPacket) throw new Error("Myntra packet mismatch.");
  const payload = data;
  return upsertMyntraOrderFromPayload(
    userId,
    connCtx.account.id,
    payload,
    "FETCH_BY_PACKET_ID"
  );
};

export const triggerMyntraMockOrderService = async (
  userId,
  {
    skus = ["SKU1", "SKU2"],
    warehouse = "WH1",
    webhookUrl,
    webhookHeaders = {},
    processingTime = 0,
    marketplaceAccountId = null,
    tagLoopRequired,
  }
) => {
  const connCtx = await getValidMyntraConnection(userId, marketplaceAccountId);

  const resolvedWebhookUrl =
    webhookUrl ||
    process.env.MYNTRA_WEBHOOK_URL ||
    `${getMyntraWebhookBaseUrl()}/api/v1/myntra-orders/webhooks/order-create?userId=${encodeURIComponent(userId)}`;

  const headersObj = {
    "content-type": "application/json",
    ...(process.env.MYNTRA_WEBHOOK_API_KEY
      ? { "x-api-key": process.env.MYNTRA_WEBHOOK_API_KEY }
      : {}),
    ...webhookHeaders,
  };

  const mockRes = await callMyntraPartnerApi(
    connCtx,
    "POST",
    "/storefront/v4/mock/order",
    {
      endpoint: {
        url: resolvedWebhookUrl,
        headers: headersObj,
        method: "POST",
      },
      processingTime,
      skus,
      warehouse,
    },
    { ppmp: "true" }
  );

  const sellerOrderId = String(
    mockRes?.sellerOrderId || mockRes?.data?.sellerOrderId || ""
  ).trim();

  if (sellerOrderId) {
    let saved = null;
    try {
      saved = await fetchMyntraOrderByIdService(
        userId,
        sellerOrderId,
        connCtx.account.id
      );
    } catch {
      saved = await upsertMyntraOrderFromPayload(
        userId,
        connCtx.account.id,
        {
          sellerOrderId,
          warehouse,
          skus,
          status: "OPEN",
          mockResponse: mockRes,
          ...(typeof tagLoopRequired === "boolean" ? { tagLoopRequired } : {}),
        },
        "MOCK_ORDER_CREATE"
      );
    }

    if (saved && typeof tagLoopRequired === "boolean") {
      saved = await prisma.$transaction(async tx => {
        await lockOrder(tx, userId, saved.sellerOrderId);
        const current = await tx.myntraOrder.findUnique({ where: { id: saved.id } });
        return tx.myntraOrder.update({
          where: { id: saved.id },
          data: { rawPayload: { ...current.rawPayload, tagLoopRequired } },
        });
      });
    }

    return { mockResponse: mockRes, order: saved };
  }

  return { mockResponse: mockRes, order: null };
};

export const listMyntraOrdersService = async (
  userId,
  { search = "", status = "", sellerOrderId = "", page = 1, limit = 20 } = {}
) => {
  const cleanSellerOrderId = String(sellerOrderId || "").trim();
  if (cleanSellerOrderId) {
    const liveOrder = await fetchMyntraOrderByIdService(userId, cleanSellerOrderId);
    return {
      orders: liveOrder ? [liveOrder] : [],
      total: liveOrder ? 1 : 0,
      page: 1,
      limit: 1,
      totalPages: 1,
    };
  }

  const safePage = Math.max(1, Number(page) || 1);
  const safeLimit = Math.min(100, Math.max(1, Number(limit) || 20));
  const cleanSearch = String(search || "").trim();
  const cleanStatus = String(status || "").trim().toUpperCase();

  // Never allocate picklists from search summaries.
  const accounts = await prisma.marketplaceAccount.findMany({
    where: { userId, isActive: true, connectionStatus: "CONNECTED", marketplace: { marketplaceCode: "MYNTRA" } },
    select: { id: true },
  });
  const qs = new URLSearchParams({
    page: String(safePage - 1),
    startDate: new Date(Date.now() - 14 * 86400000).toISOString().slice(0, 10),
    endDate: new Date().toISOString().slice(0, 10),
  });
  for (const account of accounts) {
    try {
      const ctx = await getValidMyntraConnection(userId, account.id);
      const res = await callMyntraPartnerApi(ctx, "GET", "/partner/v4/order/getOrderList?" + qs);
      const items = res?.orders ?? res?.data ?? res;
      if (!Array.isArray(items)) continue;
      for (const item of items) {
        const fields = extractOrderFields(item);
        if (!fields.sellerOrderId) continue;
        const known = await prisma.myntraOrder.findUnique({
          where: { userId_sellerOrderId: { userId, sellerOrderId: fields.sellerOrderId } },
          select: { marketplaceAccountId: true },
        });
        if (known && known.marketplaceAccountId !== account.id) continue;
        if (known && fields.orderLineIds?.length && fields.orderLineIds.every(l => l?.orderLineId && lineCode(l))) {
          await upsertMyntraOrderFromPayload(userId, account.id, item);
        } else if (!known) {
          await fetchMyntraOrderByIdService(userId, fields.sellerOrderId, account.id).catch(() => null);
        }
      }
    } catch {
      // Search can be unavailable on staging. All mutations still require a fresh GET.
    }
  }
  const where = {
    userId,
    ...(cleanStatus && cleanStatus !== "ALL" ? { status: cleanStatus } : {}),
    ...(cleanSearch ? { OR: ["sellerOrderId", "sku", "warehouse", "packetId"].map(field =>
      ({ [field]: { contains: cleanSearch, mode: "insensitive" } })) } : {}),
  };
  const [rows, total] = await Promise.all([
    prisma.myntraOrder.findMany({
      where, orderBy: [{ orderedOn: "desc" }, { id: "asc" }],
      skip: (safePage - 1) * safeLimit, take: safeLimit,
    }),
    prisma.myntraOrder.count({ where }),
  ]);
  const orders = rows.map(row => ({
    ...row, assignedTag: row.rawPayload?.assignedTag || null,
    tagLoopRequired: isOrderTagLoopRequired(row.rawPayload) || row.orderLineIds?.some?.(needsTag) || false,
  }));

  return {
    orders,
    total,
    page: safePage,
    limit: safeLimit,
    totalPages: Math.max(1, Math.ceil(total / safeLimit)),
  };
};

async function resolveWebhookTargetAccount(payload, queryUserId = null) {
  if (queryUserId?.marketplaceAccountId) return queryUserId;
  const merchantId = String(payload?.merchant_id || payload?.merchantId || payload?.sellerCode || "").trim();
  const key = extractOrderFields(payload);
  const filter = key.sellerOrderId ? { sellerOrderId: key.sellerOrderId } : key.packetId ? { packetId: key.packetId } : null;
  if (filter && !merchantId) {
    const owners = await prisma.myntraOrder.findMany({
      where: { ...filter, ...(queryUserId ? { userId: String(queryUserId) } : {}) },
      select: { userId: true, marketplaceAccountId: true }, take: 2,
    });
    if (owners.length === 1 && owners[0].marketplaceAccountId) return owners[0];
    if (owners.length > 1) return null;
  }
  const accounts = await prisma.marketplaceAccount.findMany({
    where: { ...(queryUserId ? { userId: String(queryUserId) } : {}),
      ...(merchantId ? { sellerCode: merchantId } : {}),
      connectionStatus: "CONNECTED", marketplace: { marketplaceCode: "MYNTRA" }, isActive: true },
    select: { userId: true, id: true }, take: 2,
  });
  if (accounts.length !== 1) return null;
  return { userId: accounts[0].userId, marketplaceAccountId: accounts[0].id };
}

export const handleMyntraWebhookService = async (
  eventType,
  payload,
  queryUserId = null
) => {
  const target = await resolveWebhookTargetAccount(payload, queryUserId);
  if (!target) {
    return { stored: false, reason: "No matching connected Myntra account found." };
  }

  if (eventType === "failure-inventory") {
    try {
      getIO()
        .to(`user:${target.userId}`)
        .emit("myntra:failureInventory", {
          eventType,
          payload,
          receivedAt: new Date().toISOString(),
        });
    } catch {
      // Ignore if Socket.IO is not initialized
    }
    return {
      stored: true,
      acknowledged: true,
      eventType,
      payload,
    };
  }

  const fields = extractOrderFields(payload);
  let savedOrder = null;

  if (fields.sellerOrderId) {
    const statusMap = {
      shipped: "TRANSIT",
      delivered: "TRANSIT",
      "item-cancellation": "CANCELLED",
      "on-hold": "PRIORITY",
      "un-hold": "OPEN",
    };

    const overrideStatus = statusMap[eventType];
    const normalizedPayload = {
      ...rootOf(payload),
      ...(overrideStatus ? { status: overrideStatus } : {}),
      ...(eventType === "on-hold" ? { onHold: true } : {}),
      ...(eventType === "un-hold" ? { onHold: false } : {}),
    };

    savedOrder = await upsertMyntraOrderFromPayload(
      target.userId,
      target.marketplaceAccountId,
      normalizedPayload,
      eventType
    );

    try {
      const socketEvent =
        eventType === "order-create"
          ? "myntra:orderReceived"
          : "myntra:orderUpdated";
      getIO().to(`user:${target.userId}`).emit(socketEvent, savedOrder);
    } catch {
      // Ignore if Socket.IO is not initialized
    }
  }

  return { stored: Boolean(savedOrder), eventType, order: savedOrder };
};

// ==================================================================================
// ==================== MYNTRA PPMP PARTNER FULFILLMENT APIS ========================
// ==================================================================================

const flow = fulfillment({ prisma, connect: getValidMyntraConnection, call: callMyntraPartnerApi,
  extract: extractOrderFields, documents: orderDocuments });

export const acceptMyntraOrderService = (userId, input) =>
  flow.pick(userId, [input.sellerOrderId], input);

export const rejectMyntraOrderService = async (
  userId,
  { sellerOrderId, warehouse = "WH1", orderLineEntries = [], eventTime, marketplaceAccountId = null }
) => {
  const connCtx = await orderConnection(userId, { sellerOrderId }, marketplaceAccountId);
  const formattedTime =
    eventTime || new Date().toISOString().replace("T", " ").slice(0, 19);
  const normalizedEntries = (Array.isArray(orderLineEntries) ? orderLineEntries : []).map(
    (entry) => ({
      orderLineId: entry?.orderLineId ?? entry?.id,
      rejectionReasonId: Number(entry?.rejectionReasonId ?? entry?.reasonId ?? 3),
      ...(entry?.imgUrl ? { imgUrl: entry.imgUrl } : {}),
    })
  );

  return callMyntraPartnerApi(
    connCtx,
    "PUT",
    `/partner/v4/order/${encodeURIComponent(sellerOrderId)}/reject`,
    {
      eventTime: formattedTime,
      warehouse,
      orderLineEntries: normalizedEntries,
    }
  );
};

export const readyToDispatchMyntraOrderService = async (userId, input) => {
  const ids = new Set(input.orderLineEntries?.map(e => String(e.sellerOrderId || "").trim()));
  if (ids.size !== 1 || ids.has("")) throw new Error("Submit one complete order per packet.");
  const { packetId, trackingNumber } = await flow.pack(userId, [...ids][0], input);
  return { packetId, trackingNumber };
};

export const readyToShipMyntraTrackingService = async (userId, { trackingNumber, marketplaceAccountId }) => {
  const rows = await prisma.myntraOrder.findMany({ where: { userId, trackingNumber: String(trackingNumber),
    ...(marketplaceAccountId ? { marketplaceAccountId } : {}) }, take: 2 });
  if (rows.length !== 1) throw new Error("Missing or ambiguous tracking number.");
  const { status } = await flow.ship(userId, rows[0].sellerOrderId);
  return { status };
};

export const getMyntraInvoiceDetailsService = async (
  userId,
  { packetId, marketplaceAccountId = null }
) => {
  const connCtx = await orderConnection(userId, { packetId }, marketplaceAccountId);
  return callMyntraPartnerApi(
    connCtx,
    "GET",
    `/partner/v4/packet/${encodeURIComponent(packetId)}/getInvoiceDetails`
  );
};

export const getMyntraPacketDocumentService = async (
  userId,
  { packetId, docType = "invoice", marketplaceAccountId = null }
) => {
  const connCtx = await orderConnection(userId, { packetId }, marketplaceAccountId);
  const path =
    docType === "shippingLabel"
      ? `/partner/v4/packet/${encodeURIComponent(packetId)}/shippingLabel`
      : `/partner/v4/packet/${encodeURIComponent(packetId)}/getDocument?type=invoice`;
  return callMyntraPartnerApiRaw(connCtx, "GET", path);
};

export const cancelMyntraOrderItemsService = async (
  userId,
  { sellerOrderId, items = [], marketplaceAccountId = null }
) => {
  const connCtx = await orderConnection(userId, { sellerOrderId }, marketplaceAccountId);
  const data = await callMyntraPartnerApi(
    connCtx,
    "PUT",
    `/partner/v4/order/${encodeURIComponent(sellerOrderId)}/cancelItems`,
    items
  );

  // A successful item cancellation is not necessarily a whole-order cancellation.
  await fetchMyntraOrderByIdService(userId, sellerOrderId, connCtx.account.id);

  return data;
};

export const searchMyntraInventoryService = async (
  userId,
  { skus = [], marketplaceAccountId = null }
) => {
  const connCtx = await getValidMyntraConnection(userId, marketplaceAccountId);
  return callMyntraPartnerApi(
    connCtx,
    "POST",
    "/partner/v4/inventory/search",
    skus
  );
};

export const updateMyntraInventoryService = async (
  userId,
  { entries = [], isAsync = false, marketplaceAccountId = null }
) => {
  const connCtx = await getValidMyntraConnection(userId, marketplaceAccountId);
  const endpoint = isAsync
    ? "/partner/v4/inventory/async/update"
    : "/partner/v4/inventory/update";
  const normalizedEntries = (Array.isArray(entries) ? entries : [])
    .map((e) => ({
      sku: String(e?.sku ?? e?.skuCode ?? "").trim(),
      store_code: String(e?.store_code ?? e?.warehouseId ?? "WH1").trim() || "WH1",
      quantity: Math.max(0, Number(e?.quantity ?? e?.count ?? 0)),
      processingSla: Number(e?.processingSla ?? (isAsync ? 5 : 3)),
    }))
    .filter((e) => Boolean(e.sku));
  return callMyntraPartnerApi(connCtx, "PUT", endpoint, normalizedEntries);
};

export const registerMyntraFailureInventoryCallbackService = async (
  userId,
  { url = "", headers = {}, method = "POST", marketplaceAccountId = null }
) => {
  const connCtx = await getValidMyntraConnection(userId, marketplaceAccountId);
  return callMyntraPartnerApi(connCtx, "POST", "/failureinventory/update", {
    url,
    headers,
    method,
  });
};

export const overrideMyntraDiscountService = async (
  userId,
  {
    startDate,
    endDate,
    discountType = "FlatPercent",
    discountEntries = [],
    marketplaceAccountId = null,
  }
) => {
  const connCtx = await getValidMyntraConnection(userId, marketplaceAccountId);
  return callMyntraPartnerApi(connCtx, "PUT", "/partner/v4/discount/override", {
    startDate,
    endDate,
    discountType,
    discountEntries,
  });
};

export const updateMyntraExpiryService = async (
  userId,
  { entries = [], marketplaceAccountId = null }
) => {
  const connCtx = await getValidMyntraConnection(userId, marketplaceAccountId);
  return callMyntraPartnerApi(
    connCtx,
    "PUT",
    "/partner/v4/expiry/update",
    entries
  );
};

export const upsertMyntraSkusService = async (
  userId,
  { skus = [], marketplaceAccountId = null }
) => {
  const connCtx = await getValidMyntraConnection(userId, marketplaceAccountId);
  const cleanSkus = (Array.isArray(skus) ? skus : [])
    .map((entry) => ({
      sku: String(entry?.sku ?? entry?.skuCode ?? "").trim(),
      price: Math.max(0, Number(entry?.price ?? 0) || 0),
    }))
    .filter((entry) => Boolean(entry.sku));
  return callMyntraPartnerApi(connCtx, "PUT", "/sku", cleanSkus);
};

export const upsertMyntraWarehouseSkusService = async (
  userId,
  { warehouses = [], marketplaceAccountId = null }
) => {
  const connCtx = await getValidMyntraConnection(userId, marketplaceAccountId);
  const cleanWarehouses = (Array.isArray(warehouses) ? warehouses : [])
    .map((entry) => ({
      warehouseName: String(
        entry?.warehouseName ?? entry?.warehouseCode ?? ""
      ).trim(),
      skus: Array.from(
        new Set(
          (Array.isArray(entry?.skus) ? entry.skus : [])
            .map((s) => String(s || "").trim())
            .filter(Boolean)
        )
      ),
    }))
    .filter((entry) => Boolean(entry.warehouseName) && entry.skus.length > 0);
  return callMyntraPartnerApi(connCtx, "PUT", "/warehouse", cleanWarehouses);
};

function buildMockWebhookEndpoint(userId, webhookEvent) {
  return {
    url: `${getMyntraWebhookBaseUrl()}/api/v1/myntra-orders/webhooks/${webhookEvent}?userId=${encodeURIComponent(userId)}`,
    headers: {
      "content-type": "application/json",
      ...(process.env.MYNTRA_WEBHOOK_API_KEY
        ? { "x-api-key": process.env.MYNTRA_WEBHOOK_API_KEY }
        : {}),
    },
    method: "POST",
  };
}

export const triggerMyntraMockPacketEventService = async (
  userId,
  {
    packetId,
    action,
    endpoint,
    orderLineIds = [],
    marketplaceAccountId = null,
  }
) => {
  const allowedActions = ["shipped", "delivered", "lost"];
  if (!allowedActions.includes(action)) {
    throw new Error(`Unsupported packet mock action: ${action}`);
  }
  const connCtx = await getValidMyntraConnection(userId, marketplaceAccountId);
  const resolvedEndpoint = endpoint || buildMockWebhookEndpoint(userId, action);
  return callMyntraPartnerApi(
    connCtx,
    "PUT",
    `/storefront/v4/mock/packet/${encodeURIComponent(packetId)}/${action}`,
    {
      endpoint: resolvedEndpoint,
      orderLineIds,
    }
  );
};

export const triggerMyntraMockOrderEventService = async (
  userId,
  {
    sellerOrderId,
    action,
    endpoint,
    orderLineIds = [],
    marketplaceAccountId = null,
  }
) => {
  const actionAliases = {
    itemCancellation: "itemCancellation",
    "item-cancellation": "itemCancellation",
    onhold: "onhold",
    "on-hold": "onhold",
    unhold: "unhold",
    "un-hold": "unhold",
    assignmentUpdate: "assignmentUpdate",
    "assignment-update": "assignmentUpdate",
  };
  const normalizedAction = actionAliases[action] || action;
  const allowedActions = ["itemCancellation", "onhold", "unhold", "assignmentUpdate"];
  if (!allowedActions.includes(normalizedAction)) {
    const err = new Error(`Unsupported order mock action: ${action}`);
    err.statusCode = 400;
    throw err;
  }
  const connCtx = await getValidMyntraConnection(userId, marketplaceAccountId);
  const webhookMap = {
    itemCancellation: "item-cancellation",
    onhold: "on-hold",
    unhold: "un-hold",
    assignmentUpdate: "assignment-update",
  };
  const resolvedEndpoint =
    endpoint || buildMockWebhookEndpoint(userId, webhookMap[normalizedAction]);

  const body =
    normalizedAction === "unhold" || normalizedAction === "assignmentUpdate"
      ? resolvedEndpoint
      : { endpoint: resolvedEndpoint, orderLineIds };

  return callMyntraPartnerApi(
    connCtx,
    "PUT",
    `/storefront/v4/mock/order/${encodeURIComponent(sellerOrderId)}/${normalizedAction}`,
    body
  );
};

export const triggerMyntraMockReturnService = async (
  userId,
  {
    type = "rtv",
    packetId,
    sellerOrderId,
    orderLineId,
    endpoint,
    marketplaceAccountId = null,
  }
) => {
  const connCtx = await getValidMyntraConnection(userId, marketplaceAccountId);
  const resolvedEndpoint =
    endpoint ||
    buildMockWebhookEndpoint(userId, type === "rto" ? "rto-return" : "rtv-return");

  if (type === "rto") {
    const cleanPacket = String(packetId || "").trim().replace(/^cou_/i, "");
    return callMyntraPartnerApi(
      connCtx,
      "POST",
      `/storefront/v4/mock/return/cou_${encodeURIComponent(cleanPacket)}`,
      resolvedEndpoint
    );
  }

  return callMyntraPartnerApi(connCtx, "POST", "/storefront/v4/mock/return/", {
    endpoint: resolvedEndpoint,
    sellerOrderId,
    orderLineId,
  });
};

export const updateMyntraMockReturnService = async (
  userId,
  { returnKey, endpoint, marketplaceAccountId = null }
) => {
  const connCtx = await getValidMyntraConnection(userId, marketplaceAccountId);
  const resolvedEndpoint = endpoint || {
    url: "",
    headers: {
      ...(process.env.MYNTRA_WEBHOOK_API_KEY
        ? { "x-api-key": process.env.MYNTRA_WEBHOOK_API_KEY }
        : {}),
    },
    method: "POST",
  };
  return callMyntraPartnerApi(
    connCtx,
    "PUT",
    `/storefront/v4/mock/return/${encodeURIComponent(returnKey)}/update`,
    resolvedEndpoint
  );
};

export const updateMyntraOrdersStatusService = async (userId, { sellerOrderIds, targetStatus }) => {
  const status = code(targetStatus);
  if (status === "PICKING") return flow.pick(userId, sellerOrderIds);
  if (status === "TRANSIT") {
    const { results, failures } = await flow.batch(sellerOrderIds, id => flow.ship(userId, id));
    return { updatedCount: results.length, status, failures };
  }
  if (["OPEN", "PRIORITY"].includes(status) && Array.isArray(sellerOrderIds)) {
    const { count } = await prisma.myntraOrder.updateMany({
      where: { userId, sellerOrderId: { in: sellerOrderIds }, status: { in: ["OPEN", "PRIORITY"] },
        onHold: false, picklistId: null, packetId: null }, data: { status },
    });
    return { updatedCount: count, status };
  }
  throw Object.assign(new Error("Invalid transition. Use process-picking for RTD."), { statusCode: 400 });
};

export const myntraDispatchPacketsService = (userId, input) => flow.packets(userId, input);

export const processMyntraPickingService = (userId, { sellerOrderIds, tagLoopId, sellerInvoice }) =>
  flow.process(userId, { sellerOrderIds, tagLoopId, sellerInvoice });

async function orderDocuments(row) {
  const { sellerOrderId, sku, warehouse, quantity, packetId, trackingNumber } = row;
  const result = { sellerOrderId, sku, warehouse, quantity, packetId, trackingNumber,
    assignedTag: row.rawPayload?.assignedTag || null, invoiceDocument: null, shippingLabelDocument: null };
  if (!packetId || !row.marketplaceAccountId) return result;
  const ctx = await getValidMyntraConnection(row.userId, row.marketplaceAccountId).catch(() => null);
  if (!ctx) return result;
  const path = "/partner/v4/packet/" + encodeURIComponent(packetId);
  [result.invoiceDocument, result.shippingLabelDocument] = await Promise.all(
    ["/getDocument?type=invoice", "/shippingLabel"].map(suffix =>
      callMyntraPartnerApiRaw(ctx, "GET", path + suffix).catch(() => null))
  );
  return result;
}

export const fetchMyntraDocumentsService = async (userId, { sellerOrderIds }) => {
  const { results, failures } = await flow.batch(sellerOrderIds, async sellerOrderId => {
    const row = await prisma.myntraOrder.findUnique({ where: { userId_sellerOrderId: { userId, sellerOrderId } } });
    if (!row?.marketplaceAccountId || !row.packetId) throw new Error("Missing packet.");
    return orderDocuments(row);
  });
  return { orders: results, failures };
};

export const handleMyntraOutboundOrderCreateService = async (
  sellerOrderId,
  payload = {},
  queryUserId = null
) => {
  const cleanId = String(
    sellerOrderId || payload?.sellerOrderId || payload?.orderId || ""
  ).trim();
  const target = await resolveWebhookTargetAccount(
    { ...payload, sellerOrderId: cleanId },
    queryUserId
  );
  if (!target) {
    return { stored: false, reason: "No matching connected Myntra account found." };
  }

  const hasOrderDetails =
    payload &&
    (Array.isArray(payload.orderLineEntries) ||
      Array.isArray(payload.orderLines) ||
      Array.isArray(payload.skus) ||
      payload.sku);

  if (!hasOrderDetails && cleanId) {
    try {
      const saved = await fetchMyntraOrderByIdService(
        target.userId,
        cleanId,
        target.marketplaceAccountId
      );
      try {
        getIO().to(`user:${target.userId}`).emit("myntra:orderReceived", saved);
      } catch {
        // ignore
      }
      return { stored: Boolean(saved), eventType: "order-create", order: saved };
    } catch {
      // Fall through to webhook payload upsert
    }
  }

  return handleMyntraWebhookService(
    "order-create",
    { ...payload, ...(cleanId ? { sellerOrderId: cleanId } : {}) },
    queryUserId
  );
};

export const handleMyntraOutboundPacketEventService = async (
  packetId,
  eventType,
  payload = {},
  queryUserId = null
) => {
  const cleanPacketId = String(packetId || "").trim();
  const eventLower = String(eventType || "").trim().toLowerCase();
  const target = await resolveWebhookTargetAccount({ ...payload, packetId: cleanPacketId }, queryUserId);
  if (!target) {
    return { stored: false, reason: "No matching connected Myntra account found." };
  }

  const existing = cleanPacketId
    ? await prisma.myntraOrder.findFirst({
      where: { userId: target.userId, marketplaceAccountId: target.marketplaceAccountId, packetId: cleanPacketId },
    })
    : null;

  if (existing) {
    const updated = await prisma.$transaction(async tx => {
      await lockOrder(tx, target.userId, existing.sellerOrderId);
      const current = await tx.myntraOrder.findUnique({ where: { id: existing.id } });
      return tx.myntraOrder.update({
        where: { id: existing.id },
        data: {
          ...(["shipped", "delivered"].includes(eventLower) && current.status !== "CANCELLED" ? { status: "TRANSIT" } : {}),
          lastWebhookEvent: eventLower,
          rawPayload: { ...current.rawPayload, lastPacketEvent: eventLower, lastPacketPayload: payload },
        },
      });
    });
    try {
      getIO().to(`user:${target.userId}`).emit("myntra:orderUpdated", updated);
    } catch {
      // ignore
    }
    return { stored: true, eventType: eventLower, order: updated };
  }

  if (payload?.sellerOrderId) {
    return handleMyntraWebhookService(eventLower, payload, queryUserId);
  }

  return { stored: false, eventType: eventLower, packetId: cleanPacketId };
};

export const upsertMyntraReturnFromPayload = async (
  userId,
  marketplaceAccountId,
  idOrReturnId,
  payload = {},
  eventName = null
) => {
  const root = payload?.data || payload?.return || payload || {};
  const returnId = String(
    idOrReturnId || root.id || root.returnId || root.returnReferenceId || ""
  ).trim();
  if (!returnId) {
    throw new Error("Myntra return payload is missing returnId.");
  }

  const existingRow = await prisma.myntraReturn.findUnique({
    where: {
      userId_returnId: {
        userId,
        returnId,
      },
    },
  });

  const existingRaw =
    existingRow?.rawPayload && typeof existingRow.rawPayload === "object"
      ? existingRow.rawPayload
      : {};
  const incomingRaw =
    payload && typeof payload === "object" ? payload : {};
  const wasStockSynced = existingRaw.omnichannelStockSynced === true;
  const mergedRawPayload = {
    ...existingRaw,
    ...incomingRaw,
    ...(wasStockSynced ? { omnichannelStockSynced: true } : {}),
    ...existingRaw,
    ...incomingRaw,
  };

  const inferredType =
    root.type ||
    root.returnType ||
    (returnId.startsWith("cou_") || eventName === "rto-return"
      ? "COURIER_RETURN"
      : "CUSTOMER_RETURN");
  const cleanPacketId = returnId.startsWith("cou_")
    ? returnId.slice(4)
    : String(root.packetId || "").trim() || null;
  const sellerOrderId = String(root.sellerOrderId || root.orderId || "").trim() || null;
  const returnReferenceId =
    root.returnReferenceId !== undefined && root.returnReferenceId !== null
      ? String(root.returnReferenceId).trim() || null
      : null;
  const orderLineId =
    root.orderLineId !== undefined && root.orderLineId !== null
      ? String(root.orderLineId).trim() || null
      : null;
  const trackingNumber =
    root.trackingNumber !== undefined && root.trackingNumber !== null
      ? String(root.trackingNumber).trim() || null
      : null;
  const returnWarehouseCode =
    String(root.returnWarehouseCode || root.warehouse || "").trim() || null;
  const reason = String(root.reason || "").trim() || null;
  const status = String(root.status || existingRow?.status || "CONFIRMED")
    .trim()
    .toUpperCase();
  const rawDate = root.createdOn || root.createdAt || root.eventTime;
  const parsedDate = rawDate ? new Date(rawDate) : null;
  const createdOn =
    parsedDate && !Number.isNaN(parsedDate.getTime()) ? parsedDate : null;

  return prisma.myntraReturn.upsert({
    where: {
      userId_returnId: {
        userId,
        returnId,
      },
    },
    update: {
      ...(marketplaceAccountId ? { marketplaceAccountId } : {}),
      ...(returnReferenceId ? { returnReferenceId } : {}),
      returnType: String(inferredType).trim().toUpperCase(),
      status,
      ...(sellerOrderId ? { sellerOrderId } : {}),
      ...(cleanPacketId ? { packetId: cleanPacketId } : {}),
      ...(orderLineId ? { orderLineId } : {}),
      ...(trackingNumber ? { trackingNumber } : {}),
      ...(returnWarehouseCode ? { returnWarehouseCode } : {}),
      ...(reason ? { reason } : {}),
      ...(root.items !== undefined && root.items !== null
        ? { items: root.items }
        : {}),
      ...(createdOn ? { createdOn } : {}),
      rawPayload: mergedRawPayload,
      ...(eventName ? { lastWebhookEvent: eventName } : {}),
    },
    create: {
      userId,
      marketplaceAccountId: marketplaceAccountId || null,
      returnId,
      returnReferenceId,
      returnType: String(inferredType).trim().toUpperCase(),
      status,
      sellerOrderId,
      packetId: cleanPacketId,
      orderLineId,
      trackingNumber,
      returnWarehouseCode,
      reason,
      items: root.items ?? null,
      createdOn,
      rawPayload: mergedRawPayload,
      lastWebhookEvent: eventName,
    },
  });
};

export const handleMyntraOutboundReturnEventService = async (
  idOrReturnId,
  eventType,
  payload = {},
  queryUserId = null
) => {
  const cleanId = String(idOrReturnId || "").trim();
  const target = await resolveWebhookTargetAccount(payload, queryUserId);
  if (!target) {
    return { stored: false, reason: "No matching connected Myntra account found." };
  }

  const savedReturn = await upsertMyntraReturnFromPayload(
    target.userId,
    target.marketplaceAccountId,
    cleanId || payload?.id || payload?.returnId || payload?.returnReferenceId,
    payload,
    eventType
  );

  try {
    getIO().to(`user:${target.userId}`).emit("myntra:returnUpdated", savedReturn);
  } catch {
    // ignore
  }

  const cleanPacketId = cleanId.startsWith("cou_")
    ? cleanId.slice(4)
    : String(payload?.packetId || "").trim();
  const sellerOrderId = String(payload?.sellerOrderId || "").trim();

  const existing = await prisma.myntraOrder.findFirst({
    where: {
      userId: target.userId,
      marketplaceAccountId: target.marketplaceAccountId,
      OR: [
        ...(sellerOrderId ? [{ sellerOrderId }] : []),
        ...(cleanPacketId ? [{ packetId: cleanPacketId }] : []),
      ],
    },
  });

  if (existing) {
    const updated = await prisma.$transaction(async tx => {
      await lockOrder(tx, target.userId, existing.sellerOrderId);
      const current = await tx.myntraOrder.findUnique({ where: { id: existing.id } });
      return tx.myntraOrder.update({
        where: { id: existing.id },
        data: {
          lastWebhookEvent: eventType,
          rawPayload: { ...current.rawPayload, lastReturnId: cleanId, lastReturnEvent: eventType, lastReturnPayload: payload },
        },
      });
    });
    try {
      getIO().to(`user:${target.userId}`).emit("myntra:orderUpdated", updated);
    } catch {
      // ignore
    }
    return {
      stored: true,
      eventType,
      returnId: cleanId,
      returnRecord: savedReturn,
      order: updated,
    };
  }

  return {
    stored: true,
    eventType,
    returnId: cleanId,
    returnRecord: savedReturn,
  };
};

export const handleMyntraOutboundDownloadInvoiceService = async (
  packetId,
  queryUserId = null
) => {
  const cleanPacketId = String(packetId || "").trim();
  const target = await resolveWebhookTargetAccount({ packetId: cleanPacketId }, queryUserId);
  if (!target) {
    throw new Error("No matching connected Myntra account found.");
  }
  const connCtx = await getValidMyntraConnection(
    target.userId,
    target.marketplaceAccountId
  );
  return callMyntraPartnerApiRaw(
    connCtx,
    "GET",
    `/partner/v4/packet/${encodeURIComponent(cleanPacketId)}/getDocument?type=invoice`
  );
};

// ==================================================================================
// =========== COMPLETE MYNTRA PARTNER V4 COVERAGE (RETURNS / STORES / REPORTS) =====
// ==================================================================================

export const updateMyntraDiscountLegacyService = async (
  userId,
  { payload = {}, marketplaceAccountId = null }
) => {
  const connCtx = await getValidMyntraConnection(userId, marketplaceAccountId);
  return callMyntraPartnerApi(connCtx, "PUT", "/partner/v4/discount/update", payload);
};

export const updateMyntraOrderAssignmentService = async (
  userId,
  { sellerOrderId, payload = {}, marketplaceAccountId = null }
) => {
  const connCtx = await orderConnection(userId, { sellerOrderId }, marketplaceAccountId);
  return callMyntraPartnerApi(
    connCtx,
    "PUT",
    `/partner/v4/order/${encodeURIComponent(sellerOrderId)}/assignmentUpdate`,
    payload
  );
};

export const updateMyntraOrderEventService = async (
  userId,
  { sellerOrderId, eventType, payload = {}, marketplaceAccountId = null }
) => {
  if (code(eventType) === "ACCEPT") return acceptMyntraOrderService(userId, { ...payload, sellerOrderId, marketplaceAccountId });
  const connCtx = await orderConnection(userId, { sellerOrderId }, marketplaceAccountId);
  return callMyntraPartnerApi(
    connCtx,
    "PUT",
    `/partner/v4/order/${encodeURIComponent(sellerOrderId)}/${encodeURIComponent(eventType)}`,
    payload
  );
};

export const getMyntraOrderListService = async (
  userId,
  { page = 0, statusCode, startDate, endDate, marketplaceAccountId = null } = {}
) => {
  const connCtx = await getValidMyntraConnection(userId, marketplaceAccountId);
  const qs = new URLSearchParams();
  if (page !== undefined && page !== null) qs.set("page", String(page));
  if (statusCode) qs.set("statusCode", String(statusCode));
  if (startDate) qs.set("startDate", String(startDate));
  if (endDate) qs.set("endDate", String(endDate));
  const query = qs.toString();
  try {
    return await callMyntraPartnerApi(
      connCtx,
      "GET",
      `/partner/v4/order/getOrderList${query ? `?${query}` : ""}`
    );
  } catch {
    // Mockify stage server does not support getOrderList; refresh via GET /partner/v4/order/{id}
    return listMyntraOrdersService(userId, {
      status: statusCode || "",
      page: Number(page || 0) + 1,
      limit: 100,
    });
  }
};

export const uploadMyntraCreditNoteService = async (
  userId,
  { payload = {}, marketplaceAccountId = null }
) => {
  const connCtx = await getValidMyntraConnection(userId, marketplaceAccountId);
  return callMyntraPartnerApi(
    connCtx,
    "POST",
    "/partner/v4/returns/creditNote/upload",
    payload
  );
};

export const downloadMyntraCreditNoteService = async (
  userId,
  { payload = {}, marketplaceAccountId = null }
) => {
  const connCtx = await getValidMyntraConnection(userId, marketplaceAccountId);
  return callMyntraPartnerApiRaw(
    connCtx,
    "POST",
    "/partner/v4/returns/creditNote/download",
    payload
  );
};

export const searchMyntraReturnReconService = async (
  userId,
  { payload = {}, marketplaceAccountId = null }
) => {
  const body = payload && typeof payload === "object" ? { ...payload } : {};
  const returnId = String(body.id || body.returnId || "").trim();
  delete body.returnId;
  if (returnId) {
    body.id = returnId;
  } else {
    const hasSearchFilter = Boolean(
      body.startDate ||
        body.endDate ||
        (Array.isArray(body.destinationWarehouseIds) &&
          body.destinationWarehouseIds.length > 0) ||
        body.returnType
    );
    if (!hasSearchFilter) {
      const err = new Error(
        "Provide Return ID (id) or return search filters (startDate/endDate/destinationWarehouseIds/returnType)."
      );
      err.statusCode = 400;
      throw err;
    }
  }

  const connCtx = await getValidMyntraConnection(userId, marketplaceAccountId);
  let res = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      res = await callMyntraPartnerApi(
        connCtx,
        "POST",
        "/partner/v4/returns/returnRecon",
        body
      );
      break;
    } catch (err) {
      if (attempt === 0 && /Error while retrieving|timeout|502|503/i.test(String(err?.message || ""))) {
        await new Promise((r) => setTimeout(r, 250));
        continue;
      }
      throw err;
    }
  }

  const list = Array.isArray(res)
    ? res
    : Array.isArray(res?.returns)
      ? res.returns
      : Array.isArray(res?.data)
        ? res.data
        : [];
  for (const item of list) {
    if (!item || typeof item !== "object") continue;
    const rId = item.id || item.returnId || item.returnReferenceId;
    if (!rId) continue;
    await upsertMyntraReturnFromPayload(
      userId,
      connCtx.account.id,
      String(rId),
      item,
      "return-recon"
    ).catch(() => null);
  }

  return res;
};

export const getMyntraPacketCreditNoteDetailsService = async (
  userId,
  { packetId, marketplaceAccountId = null }
) => {
  const connCtx = await getValidMyntraConnection(userId, marketplaceAccountId);
  return callMyntraPartnerApi(
    connCtx,
    "GET",
    `/partner/v4/packet/${encodeURIComponent(packetId)}/creditNoteDetails`
  );
};

export const getMyntraReturnCreditNoteDetailsService = async (
  userId,
  { returnId, usePlural = true, marketplaceAccountId = null }
) => {
  const connCtx = await getValidMyntraConnection(userId, marketplaceAccountId);
  const seg = usePlural ? "returns" : "return";
  return callMyntraPartnerApi(
    connCtx,
    "GET",
    `/partner/v4/${seg}/${encodeURIComponent(returnId)}/creditNoteDetails`
  );
};

export const updateMyntraStoreStatusService = async (
  userId,
  { payload = {}, marketplaceAccountId = null }
) => {
  const connCtx = await getValidMyntraConnection(userId, marketplaceAccountId);
  return callMyntraPartnerApi(
    connCtx,
    "POST",
    "/partner/v4/stores/update_status",
    payload
  );
};

export const fetchMyntraStoreJobStatusService = async (
  userId,
  { payload = {}, version = "v4", marketplaceAccountId = null }
) => {
  const connCtx = await getValidMyntraConnection(userId, marketplaceAccountId);
  const prefix = version === "v3" ? "/partner/v3" : "/partner/v4";
  return callMyntraPartnerApi(connCtx, "POST", `${prefix}/stores/fetch_status`, payload);
};

export const fetchMyntraStoreWhStatusService = async (
  userId,
  { version = "v4", marketplaceAccountId = null } = {}
) => {
  const connCtx = await getValidMyntraConnection(userId, marketplaceAccountId);
  const path =
    version === "v3"
      ? "/partner/v3/stores/fetch_status/"
      : "/partner/v4/stores/fetch_wh_status";
  return callMyntraPartnerApi(connCtx, "GET", path);
};

export const fetchMyntraPaymentReportService = async (
  userId,
  { reportType, payload = {}, usePlural = true, marketplaceAccountId = null }
) => {
  const connCtx = await getValidMyntraConnection(userId, marketplaceAccountId);
  const seg = usePlural ? "reports" : "report";
  return callMyntraPartnerApi(
    connCtx,
    "POST",
    `/partner/v4/payments/${seg}/${encodeURIComponent(reportType)}`,
    payload
  );
};

export const getMyntraPaymentHistoryService = async (
  userId,
  {
    paymentMethod,
    fromDate,
    toDate,
    pageNo = 0,
    pageSize = 20,
    marketplaceAccountId = null,
  }
) => {
  const connCtx = await getValidMyntraConnection(userId, marketplaceAccountId);
  const qs = new URLSearchParams();
  if (fromDate) qs.set("fromDate", String(fromDate));
  if (toDate) qs.set("toDate", String(toDate));
  if (pageNo !== undefined && pageNo !== null) qs.set("pageNo", String(pageNo));
  if (pageSize !== undefined && pageSize !== null) qs.set("pageSize", String(pageSize));
  const query = qs.toString();
  return callMyntraPartnerApi(
    connCtx,
    "GET",
    `/partner/v4/payments/history/${encodeURIComponent(paymentMethod)}${query ? `?${query}` : ""}`
  );
};

export const getMyntraSellerOtpService = async (
  userId,
  { storeCode, marketplaceAccountId = null }
) => {
  const connCtx = await getValidMyntraConnection(userId, marketplaceAccountId);
  return callMyntraPartnerApi(
    connCtx,
    "GET",
    `/partner/v4/otp/store/${encodeURIComponent(storeCode)}`
  );
};
