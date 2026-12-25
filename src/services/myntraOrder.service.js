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
  const root = rawPayload && typeof rawPayload === "object" ? rawPayload : {};
  if (
    root.tagLoopRequired === true ||
    root.isTagLoopRequired === true ||
    root.tag_loop_required === true
  ) {
    return true;
  }
  if (Array.isArray(root.orderLineEntries)) {
    return root.orderLineEntries.some(
      (l) => l?.tagLoopRequired === true || l?.isTagLoopRequired === true
    );
  }
  return false;
}

function mapMyntraStatusToUi(rawStatus, onHold = false) {
  if (onHold) return "PRIORITY";
  const s = String(rawStatus || "").trim().toUpperCase();
  if (["CANCELLED", "CANCELED", "CN", "CA"].includes(s)) {
    return "CANCELLED";
  }
  if (["PICKING", "ACCEPTED", "WP"].includes(s)) {
    return "PICKING";
  }
  if (
    [
      "PACKED",
      "PK",
      "RTD",
      "READY_TO_DISPATCH",
      "RTS",
      "READY_TO_SHIP",
      "SHIPPED",
      "TRANSIT",
      "IN_TRANSIT",
      "DELIVERED",
      "SH",
      "DL",
    ].includes(s)
  ) {
    return "TRANSIT";
  }
  if (["PRIORITY", "ON_HOLD", "ONHOLD"].includes(s)) {
    return "PRIORITY";
  }
  return "OPEN";
}

function extractOrderFields(payload) {
  const root = payload?.data || payload?.order || payload || {};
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
    ).trim() || "WH1";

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

  const lineOnHold = lines.some((l) => Boolean(l?.onHold));
  const onHold = Boolean(
    root.onHold ||
      root.isOnHold ||
      lineOnHold ||
      String(root.status || "").toUpperCase() === "ON_HOLD"
  );
  const lineStatusCode =
    lines
      .map((l) => String(l?.status_code || l?.status || "").trim())
      .find(Boolean) || "";
  let status = mapMyntraStatusToUi(
    root.status || root.orderStatus || lineStatusCode,
    onHold
  );
  if ((packetId || trackingNumber) && status !== "CANCELLED" && !onHold) {
    status = "TRANSIT";
  }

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
    "Content-Type": "application/json",
    access_token: token,
    "x-partner-store": "MYNTRA",
    ...(connCtx.mockingPartnerName
      ? { "mocking-partner-name": connCtx.mockingPartnerName }
      : {}),
    ...extraHeaders,
  });

  const url = `${connCtx.gateway}${endpointPath}`;
  let res = await fetch(url, {
    method,
    headers: buildHeaders(connCtx.accessToken),
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });

  if ((res.status === 401 || res.status === 477) && connCtx.refreshToken) {
    const newToken = await refreshMyntraToken(connCtx);
    connCtx.accessToken = newToken;
    res = await fetch(url, {
      method,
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

  if (!res.ok || json?.success === false) {
    const msg =
      json?.statusMessage ||
      json?.message ||
      json?.error ||
      (text ? `Myntra API error (${res.status}): ${text.slice(0, 250)}` : `Myntra API error (${res.status})`);
    const err = new Error(msg);
    err.statusCode = res.status >= 400 && res.status < 500 ? res.status : 400;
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
      headers: buildHeaders(connCtx.accessToken),
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });

    if ((res.status === 401 || res.status === 477) && connCtx.refreshToken) {
      const newToken = await refreshMyntraToken(connCtx);
      connCtx.accessToken = newToken;
      res = await fetch(url, {
        method,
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
      throw new Error(`Myntra document error (${res.status}): ${errText}`);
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

  const existingRow = await prisma.myntraOrder.findUnique({
    where: {
      userId_sellerOrderId: {
        userId,
        sellerOrderId: fields.sellerOrderId,
      },
    },
    select: {
      status: true,
      onHold: true,
      warehouse: true,
      sku: true,
      itemsCount: true,
      quantity: true,
      orderLineIds: true,
      rawPayload: true,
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

  // Never downgrade an order across OPEN/PRIORITY -> PICKING -> DISPATCH -> TRANSIT -> CANCELLED
  const statusRank = {
    OPEN: 1,
    PRIORITY: 1,
    PICKING: 2,
    DISPATCH: 3,
    TRANSIT: 4,
    CANCELLED: 5,
  };
  let resolvedStatus = fields.status;
  if (
    existingRow &&
    !fields.onHold &&
    (statusRank[existingRow.status] || 0) > (statusRank[fields.status] || 0)
  ) {
    resolvedStatus = existingRow.status;
  }

  const hasNewLines =
    Array.isArray(fields.orderLineIds) && fields.orderLineIds.length > 0;

  const record = await prisma.myntraOrder.upsert({
    where: {
      userId_sellerOrderId: {
        userId,
        sellerOrderId: fields.sellerOrderId,
      },
    },
    update: {
      ...(marketplaceAccountId ? { marketplaceAccountId } : {}),
      ...(fields.packetId ? { packetId: fields.packetId } : {}),
      ...(fields.trackingNumber ? { trackingNumber: fields.trackingNumber } : {}),
      ...(fields.warehouse
        ? { warehouse: fields.warehouse }
        : existingRow?.warehouse
          ? {}
          : { warehouse: null }),
      ...(fields.sku
        ? { sku: fields.sku }
        : existingRow?.sku
          ? {}
          : { sku: null }),
      ...(hasNewLines ? { orderLineIds: fields.orderLineIds } : {}),
      ...(fields.itemsCount > 0 ? { itemsCount: fields.itemsCount } : {}),
      ...(fields.quantity > 0 ? { quantity: fields.quantity } : {}),
      status: resolvedStatus,
      onHold: fields.onHold,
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

  if (record.sku) {
    const skuParts = String(record.sku)
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const totalQty = Math.max(1, Number(record.quantity) || skuParts.length || 1);
    const perSkuQty = Math.max(1, Math.floor(totalQty / Math.max(1, skuParts.length)));
    const orderItems = skuParts.map((sku) => ({ sku, quantity: perSkuQty }));

    const isRecentOrder =
      record.createdAt &&
      Date.now() - new Date(record.createdAt).getTime() <= 10 * 60 * 1000;
    const shouldDeduct =
      !wasStockSynced &&
      record.status !== "CANCELLED" &&
      (!existingRow || !String(existingRow.sku || "").trim() || isRecentOrder);

    if (shouldDeduct) {
      try {
        const claimed = await prisma.$executeRaw`
          UPDATE "Myntra_Orders"
          SET "rawPayload" = COALESCE("rawPayload"::jsonb, '{}'::jsonb) || '{"omnichannelStockSynced": true}'::jsonb
          WHERE "id" = ${record.id}
            AND COALESCE(("rawPayload"::jsonb->>'omnichannelStockSynced')::boolean, false) = false
        `;
        if (claimed > 0) {
          await syncOrderStockFromDefaultWarehouse({
            userId,
            items: orderItems,
            mode: "DEDUCT",
          });
        }
      } catch (err) {
        console.warn("[Omnichannel] Myntra order deduct failed:", err?.message);
      }
    } else if (
      existingRow &&
      existingRow.status !== "CANCELLED" &&
      record.status === "CANCELLED" &&
      (wasStockSynced || isRecentOrder)
    ) {
      try {
        const claimedRestore = await prisma.$executeRaw`
          UPDATE "Myntra_Orders"
          SET "rawPayload" = COALESCE("rawPayload"::jsonb, '{}'::jsonb) || '{"omnichannelStockSynced": false}'::jsonb
          WHERE "id" = ${record.id}
            AND COALESCE(("rawPayload"::jsonb->>'omnichannelStockSynced')::boolean, false) = true
        `;
        if (claimedRestore > 0) {
          await syncOrderStockFromDefaultWarehouse({
            userId,
            items: orderItems,
            mode: "RESTORE",
          });
        }
      } catch (err) {
        console.warn("[Omnichannel] Myntra order restore failed:", err?.message);
      }
    }
  }

  return record;
};

export const fetchMyntraOrderByIdService = async (
  userId,
  sellerOrderId,
  marketplaceAccountId = null
) => {
  const cleanId = String(sellerOrderId || "").trim();
  if (!cleanId) {
    throw new Error("sellerOrderId is required.");
  }

  const connCtx = await getValidMyntraConnection(userId, marketplaceAccountId);
  const data = await callMyntraPartnerApi(
    connCtx,
    "GET",
    `/partner/v4/order/${encodeURIComponent(cleanId)}`
  );

  const payload = data?.sellerOrderId ? data : { sellerOrderId: cleanId, ...data };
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

  const connCtx = await getValidMyntraConnection(userId, marketplaceAccountId);
  const data = await callMyntraPartnerApi(
    connCtx,
    "GET",
    `/partner/v4/packet/${encodeURIComponent(cleanPacket)}`
  );

  const payload = data?.packetId ? data : { packetId: cleanPacket, ...data };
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
      const prevRaw =
        saved.rawPayload && typeof saved.rawPayload === "object"
          ? saved.rawPayload
          : {};
      saved = await prisma.myntraOrder.update({
        where: { id: saved.id },
        data: {
          rawPayload: {
            ...prevRaw,
            tagLoopRequired,
          },
        },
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

  const connCtx = await getValidMyntraConnection(userId);
  const endDate = new Date().toISOString().slice(0, 10);
  const startDate = new Date(Date.now() - 14 * 24 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 10);

  const qs = new URLSearchParams({
    page: String(safePage - 1),
    startDate,
    endDate,
  });
  if (cleanStatus && cleanStatus !== "ALL") {
    qs.set("statusCode", cleanStatus);
  }

  let liveItems = [];
  try {
    const listRes = await callMyntraPartnerApi(
      connCtx,
      "GET",
      `/partner/v4/order/getOrderList?${qs.toString()}`
    );
    liveItems = Array.isArray(listRes?.orders)
      ? listRes.orders
      : Array.isArray(listRes?.data)
        ? listRes.data
        : Array.isArray(listRes)
          ? listRes
          : [];
  } catch {
    // Mockify stage server does not support getOrderList; refresh known sellerOrderIds live via GET /partner/v4/order/{id}
    const knownRows = await prisma.myntraOrder.findMany({
      where: {
        userId,
        ...(cleanStatus && cleanStatus !== "ALL" ? { status: cleanStatus } : {}),
      },
      orderBy: { orderedOn: "desc" },
      take: safeLimit,
    });

    const refreshed = [];
    for (const row of knownRows) {
      let livePayload = null;
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const data = await callMyntraPartnerApi(
            connCtx,
            "GET",
            `/partner/v4/order/${encodeURIComponent(row.sellerOrderId)}`
          );
          livePayload = data?.sellerOrderId
            ? data
            : { sellerOrderId: row.sellerOrderId, ...data };
          break;
        } catch {
          // Retry once on transient Mockify error
        }
      }

      const fallbackPayload =
        row.rawPayload && typeof row.rawPayload === "object"
          ? {
              ...row.rawPayload,
              sellerOrderId: row.sellerOrderId,
              warehouse: row.warehouse || row.rawPayload.warehouse,
              sku: row.sku || row.rawPayload.sku,
              quantity: row.quantity || row.rawPayload.quantity,
              packetId: row.packetId || row.rawPayload.packetId,
              trackingNumber:
                row.trackingNumber || row.rawPayload.trackingNumber,
              orderLineIds:
                Array.isArray(row.orderLineIds) && row.orderLineIds.length > 0
                  ? row.orderLineIds
                  : row.rawPayload.orderLineIds,
              orderedOn: row.orderedOn || row.rawPayload.orderedOn,
            }
          : {
              sellerOrderId: row.sellerOrderId,
              warehouse: row.warehouse,
              sku: row.sku,
              quantity: row.quantity,
              packetId: row.packetId,
              trackingNumber: row.trackingNumber,
              orderLineIds: row.orderLineIds,
              orderedOn: row.orderedOn,
            };

      const payload = livePayload || fallbackPayload;
      if (livePayload) {
        await upsertMyntraOrderFromPayload(
          userId,
          connCtx.account.id,
          livePayload
        ).catch(() => null);
      }
      const liveFields = livePayload ? extractOrderFields(livePayload) : null;
      const statusRank = {
        OPEN: 1,
        PRIORITY: 1,
        PICKING: 2,
        DISPATCH: 3,
        TRANSIT: 4,
        CANCELLED: 5,
      };
      let effectiveStatus =
        liveFields && liveFields.status && liveFields.status !== "OPEN"
          ? liveFields.status
          : row.status;
      if (
        !liveFields?.onHold &&
        (statusRank[row.status] || 0) > (statusRank[effectiveStatus] || 0)
      ) {
        effectiveStatus = row.status;
      }
      refreshed.push({
        ...fallbackPayload,
        ...payload,
        status: effectiveStatus,
        picklistId: row.picklistId || null,
        assignedTag:
          row.rawPayload?.assignedTag || payload?.assignedTag || null,
        tagLoopRequired:
          isOrderTagLoopRequired(payload) ||
          isOrderTagLoopRequired(row.rawPayload),
      });
    }
    liveItems = refreshed.filter(Boolean);
  }

  let orders = liveItems
    .filter((item) => item && (item.sellerOrderId || item.orderId))
    .map((item) => {
      const fields = extractOrderFields(item);
      return {
        id: String(fields.sellerOrderId),
        userId,
        marketplaceAccountId: connCtx.account.id,
        sellerOrderId: fields.sellerOrderId,
        picklistId: item.picklistId || null,
        packetId: fields.packetId,
        trackingNumber: fields.trackingNumber,
        warehouse: fields.warehouse,
        sku: fields.sku,
        itemsCount: fields.itemsCount,
        quantity: fields.quantity,
        status: item.status || fields.status,
        onHold: fields.onHold,
        orderLineIds: fields.orderLineIds,
        rawPayload: item,
        orderedOn: fields.orderedOn,
        tagLoopRequired: isOrderTagLoopRequired(item),
        assignedTag: item?.assignedTag || null,
      };
    });

  if (cleanStatus && cleanStatus !== "ALL") {
    orders = orders.filter((o) => String(o.status || "").toUpperCase() === cleanStatus);
  }

  const missingPicklistOrderIds = orders
    .filter((o) => String(o.status || "").toUpperCase() === "PICKING" && !o.picklistId)
    .map((o) => o.sellerOrderId);
  if (missingPicklistOrderIds.length > 0) {
    const autoAssigned = await assignPicklistIdsForOrders(userId, missingPicklistOrderIds);
    for (const o of orders) {
      if (!o.picklistId && autoAssigned[o.sellerOrderId]) {
        o.picklistId = autoAssigned[o.sellerOrderId];
      }
    }
  }
  if (cleanSearch) {
    const q = cleanSearch.toLowerCase();
    orders = orders.filter(
      (o) =>
        String(o.sellerOrderId || "").toLowerCase().includes(q) ||
        String(o.sku || "").toLowerCase().includes(q) ||
        String(o.warehouse || "").toLowerCase().includes(q) ||
        String(o.packetId || "").toLowerCase().includes(q)
    );
  }

  const total = orders.length;

  return {
    orders,
    total,
    page: safePage,
    limit: safeLimit,
    totalPages: Math.max(1, Math.ceil(total / safeLimit)),
  };
};

async function resolveWebhookTargetAccount(payload, queryUserId = null) {
  if (queryUserId) {
    const acc = await prisma.marketplaceAccount.findFirst({
      where: {
        userId: String(queryUserId),
        marketplace: { marketplaceCode: "MYNTRA" },
        isActive: true,
      },
    });
    return { userId: String(queryUserId), marketplaceAccountId: acc?.id || null };
  }

  const merchantId = String(
    payload?.merchant_id || payload?.merchantId || payload?.sellerCode || ""
  ).trim();

  if (merchantId) {
    const acc = await prisma.marketplaceAccount.findFirst({
      where: {
        sellerCode: merchantId,
        marketplace: { marketplaceCode: "MYNTRA" },
        isActive: true,
      },
    });
    if (acc) {
      return { userId: acc.userId, marketplaceAccountId: acc.id };
    }
  }

  const fallbackAcc = await prisma.marketplaceAccount.findFirst({
    where: {
      connectionStatus: "CONNECTED",
      marketplace: { marketplaceCode: "MYNTRA" },
      isActive: true,
    },
    orderBy: { updatedAt: "desc" },
  });

  return fallbackAcc
    ? { userId: fallbackAcc.userId, marketplaceAccountId: fallbackAcc.id }
    : null;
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
    console.warn("[Myntra Failure Inventory Webhook]", {
      userId: target.userId,
      payload,
    });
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
      "order-create": "OPEN",
      shipped: "TRANSIT",
      delivered: "TRANSIT",
      "item-cancellation": "CANCELLED",
      "on-hold": "PRIORITY",
      "un-hold": "OPEN",
    };

    const overrideStatus = statusMap[eventType];
    const normalizedPayload = {
      ...payload,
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

async function assignPicklistIdsForOrders(userId, sellerOrderIds = []) {
  const cleanIds = Array.from(
    new Set(
      (Array.isArray(sellerOrderIds) ? sellerOrderIds : [])
        .map((id) => String(id || "").trim())
        .filter(Boolean)
    )
  );
  if (cleanIds.length === 0) return {};

  const MAX_ORDERS_PER_PICKLIST = 100;
  const picklistAssignments = {};

  const generateUniquePicklistId = async (tx) => {
    for (let attempt = 0; attempt < 15; attempt++) {
      const rand8 = String(Math.floor(10000000 + Math.random() * 90000000));
      const candidate = `OP${rand8}`;
      const exists = await tx.myntraPicklist.findUnique({
        where: { picklistId: candidate },
        select: { id: true },
      });
      if (!exists) return candidate;
    }
    return `OP${String(Date.now()).slice(-8)}`;
  };

  await prisma.$transaction(async (tx) => {
    const targetOrders = await tx.myntraOrder.findMany({
      where: { userId, sellerOrderId: { in: cleanIds } },
      orderBy: { orderedOn: "asc" },
      select: { id: true, sellerOrderId: true, quantity: true, picklistId: true },
    });

    const alreadyAssigned = targetOrders.filter((o) => Boolean(o.picklistId));
    for (const ord of alreadyAssigned) {
      picklistAssignments[ord.sellerOrderId] = ord.picklistId;
    }
    if (alreadyAssigned.length > 0) {
      await tx.myntraOrder.updateMany({
        where: { id: { in: alreadyAssigned.map((o) => o.id) } },
        data: { status: "PICKING" },
      });
    }

    const unassigned = targetOrders.filter((o) => !o.picklistId);
    for (let i = 0; i < unassigned.length; i += MAX_ORDERS_PER_PICKLIST) {
      const chunk = unassigned.slice(i, i + MAX_ORDERS_PER_PICKLIST);
      const generatedPicklistId = await generateUniquePicklistId(tx);
      const totalQty = chunk.reduce(
        (sum, o) => sum + Math.max(1, Number(o.quantity) || 1),
        0
      );
      const hasSingle = chunk.some((o) => (Number(o.quantity) || 1) <= 1);
      const hasMulti = chunk.some((o) => (Number(o.quantity) || 1) > 1);
      const typeLabel =
        hasSingle && hasMulti
          ? "Single+Multi"
          : chunk.length > 1
            ? "Single+Multi"
            : hasMulti
              ? "Multi"
              : "Single";

      await tx.myntraPicklist.create({
        data: {
          userId,
          picklistId: generatedPicklistId,
          status: "PICK_INITIATED",
          orderCount: chunk.length,
          totalQuantity: totalQty,
          type: typeLabel,
        },
      });

      await tx.myntraOrder.updateMany({
        where: { id: { in: chunk.map((o) => o.id) } },
        data: {
          status: "PICKING",
          picklistId: generatedPicklistId,
        },
      });

      for (const ord of chunk) {
        picklistAssignments[ord.sellerOrderId] = generatedPicklistId;
      }
    }
  });

  return picklistAssignments;
}

export const acceptMyntraOrderService = async (
  userId,
  { sellerOrderId, warehouse = "WH1", orderLineEntries = [], eventTime, marketplaceAccountId = null }
) => {
  const connCtx = await getValidMyntraConnection(userId, marketplaceAccountId);
  const formattedTime =
    eventTime || new Date().toISOString().replace("T", " ").slice(0, 19);

  const data = await callMyntraPartnerApi(
    connCtx,
    "PUT",
    `/partner/v4/order/${encodeURIComponent(sellerOrderId)}/accept`,
    {
      eventTime: formattedTime,
      warehouse,
      orderLineEntries,
    }
  );

  await prisma.myntraOrder.updateMany({
    where: { userId, sellerOrderId: String(sellerOrderId) },
    data: { status: "PICKING" },
  });
  await assignPicklistIdsForOrders(userId, [sellerOrderId]);

  return data;
};

export const rejectMyntraOrderService = async (
  userId,
  { sellerOrderId, warehouse = "WH1", orderLineEntries = [], eventTime, marketplaceAccountId = null }
) => {
  const connCtx = await getValidMyntraConnection(userId, marketplaceAccountId);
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

export const readyToDispatchMyntraOrderService = async (
  userId,
  { warehouse = "WH1", orderLineEntries = [], marketplaceAccountId = null }
) => {
  if (!Array.isArray(orderLineEntries) || orderLineEntries.length === 0) {
    const err = new Error("orderLineEntries must be a non-empty array.");
    err.statusCode = 400;
    throw err;
  }
  const connCtx = await getValidMyntraConnection(userId, marketplaceAccountId);
  const data = await callMyntraPartnerApi(
    connCtx,
    "PUT",
    "/partner/v4/order/readyToDispatch",
    {
      warehouse,
      orderLineEntries,
    }
  );

  const orderIds = Array.from(
    new Set(
      (orderLineEntries || [])
        .map((e) => String(e?.sellerOrderId || "").trim())
        .filter(Boolean)
    )
  );
  if (orderIds.length > 0) {
    await prisma.myntraOrder.updateMany({
      where: { userId, sellerOrderId: { in: orderIds } },
      data: { status: "PICKING" },
    });
  }

  return data;
};

export const readyToShipMyntraTrackingService = async (
  userId,
  { trackingNumber, marketplaceAccountId = null }
) => {
  const connCtx = await getValidMyntraConnection(userId, marketplaceAccountId);
  const data = await callMyntraPartnerApi(
    connCtx,
    "PUT",
    `/partner/v4/trackingNumber/${encodeURIComponent(trackingNumber)}/readyToShip`
  );

  await prisma.myntraOrder.updateMany({
    where: { userId, trackingNumber: String(trackingNumber) },
    data: { status: "TRANSIT" },
  });

  return data;
};

export const getMyntraInvoiceDetailsService = async (
  userId,
  { packetId, marketplaceAccountId = null }
) => {
  const connCtx = await getValidMyntraConnection(userId, marketplaceAccountId);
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
  const connCtx = await getValidMyntraConnection(userId, marketplaceAccountId);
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
  const connCtx = await getValidMyntraConnection(userId, marketplaceAccountId);
  const data = await callMyntraPartnerApi(
    connCtx,
    "PUT",
    `/partner/v4/order/${encodeURIComponent(sellerOrderId)}/cancelItems`,
    items
  );

  await prisma.myntraOrder.updateMany({
    where: { userId, sellerOrderId: String(sellerOrderId) },
    data: { status: "CANCELLED" },
  });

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

export const updateMyntraOrdersStatusService = async (
  userId,
  {
    sellerOrderIds = [],
    targetStatus,
    trackingByOrderId = {},
    packetByOrderId = {},
  }
) => {
  const allowed = ["OPEN", "PRIORITY", "PICKING", "DISPATCH", "TRANSIT"];
  const cleanStatus = String(targetStatus || "").trim().toUpperCase();
  if (!allowed.includes(cleanStatus)) {
    throw new Error(`Invalid targetStatus: ${targetStatus}`);
  }

  const cleanIds = Array.from(
    new Set(
      (Array.isArray(sellerOrderIds) ? sellerOrderIds : [])
        .map((id) => String(id || "").trim())
        .filter(Boolean)
    )
  );
  if (cleanIds.length === 0) {
    return { updatedCount: 0, status: cleanStatus };
  }

  const transitResolvedMap = new Map();

  if (cleanStatus === "TRANSIT") {
    const connCtx = await getValidMyntraConnection(userId);
    const shippedTrackingNumbers = new Set();

    for (const sellerOrderId of cleanIds) {
      let trackingNumber =
        String(trackingByOrderId?.[sellerOrderId] || "").trim() || null;
      let packetId =
        String(packetByOrderId?.[sellerOrderId] || "").trim() || null;

      if (!trackingNumber || !packetId) {
        const fresh = await callMyntraPartnerApi(
          connCtx,
          "GET",
          `/partner/v4/order/${encodeURIComponent(sellerOrderId)}`
        ).catch(() => null);
        const extracted = fresh ? extractOrderFields(fresh) : {};
        trackingNumber = trackingNumber || extracted.trackingNumber || null;
        packetId = packetId || extracted.packetId || null;
      }

      if (!trackingNumber && packetId) {
        const pktRes = await callMyntraPartnerApi(
          connCtx,
          "GET",
          `/partner/v4/packet/${encodeURIComponent(packetId)}`
        ).catch(() => null);
        const pktExtracted = pktRes ? extractOrderFields(pktRes) : {};
        trackingNumber = pktExtracted.trackingNumber || null;
      }

      if (!trackingNumber) {
        const err = new Error(
          `[Myntra ReadyToShip] Tracking number is missing for ${sellerOrderId}. Please complete Dispatch (RTD) first.`
        );
        err.statusCode = 400;
        throw err;
      }

      transitResolvedMap.set(sellerOrderId, {
        ...(packetId ? { packetId } : {}),
        ...(trackingNumber ? { trackingNumber } : {}),
      });

      if (shippedTrackingNumbers.has(trackingNumber)) {
        continue;
      }

      try {
        await callMyntraPartnerApi(
          connCtx,
          "PUT",
          `/partner/v4/trackingNumber/${encodeURIComponent(trackingNumber)}/readyToShip`
        );
        shippedTrackingNumbers.add(trackingNumber);
      } catch (e) {
        e.message = `[Myntra ReadyToShip] ${e.message}`;
        throw e;
      }
    }
  }

  // Sync to Myntra Partner API strictly for PICKING (Accept only)
  const acceptResponses = {};
  if (cleanStatus === "PICKING") {
    const connCtx = await getValidMyntraConnection(userId);
    const formattedTime = new Date().toISOString().replace("T", " ").slice(0, 19);

    for (const sellerOrderId of cleanIds) {
      const buildAcceptLines = (lines) =>
        lines
          .filter((l) => {
            const lineId = l?.orderLineId || l?.id;
            const code = String(l?.status_code || "").toUpperCase();
            return lineId && (!code || code === "AP");
          })
          .map((l) => ({ orderLineId: l?.orderLineId || l?.id }));

      const fresh = await callMyntraPartnerApi(
        connCtx,
        "GET",
        `/partner/v4/order/${encodeURIComponent(sellerOrderId)}`
      );
      const extracted = extractOrderFields(fresh);
      const rawLines = Array.isArray(extracted.orderLineIds)
        ? extracted.orderLineIds
        : [];
      const acceptLines = buildAcceptLines(rawLines);

      if (acceptLines.length === 0) {
        const err = new Error(
          `[Myntra Accept] No eligible orderLineId found for ${sellerOrderId} to accept on Myntra.`
        );
        err.statusCode = 400;
        throw err;
      }

      const resolvedWarehouse =
        (rawLines.length > 0 && rawLines[0]?.warehouse) ||
        extracted.warehouse ||
        null;
      if (!resolvedWarehouse) {
        const err = new Error(
          `[Myntra Accept] Warehouse is missing for ${sellerOrderId}.`
        );
        err.statusCode = 400;
        throw err;
      }

      try {
        const acceptRes = await callMyntraPartnerApi(
          connCtx,
          "PUT",
          `/partner/v4/order/${encodeURIComponent(sellerOrderId)}/accept`,
          {
            eventTime: formattedTime,
            warehouse: resolvedWarehouse,
            orderLineEntries: acceptLines,
          }
        );
        acceptResponses[sellerOrderId] = acceptRes;
      } catch (e) {
        e.message = `[Myntra Accept] ${e.message}`;
        throw e;
      }
    }
  }

  const resolvedStatus = cleanStatus === "DISPATCH" ? "PICKING" : cleanStatus;
  const picklistAssignments = {};

  if (resolvedStatus === "PICKING") {
    Object.assign(
      picklistAssignments,
      await assignPicklistIdsForOrders(userId, cleanIds)
    );
  } else if (cleanStatus === "TRANSIT") {
    for (const sellerOrderId of cleanIds) {
      const resolved = transitResolvedMap.get(sellerOrderId) || {};
      await prisma.myntraOrder.updateMany({
        where: { userId, sellerOrderId },
        data: {
          status: resolvedStatus,
          ...resolved,
        },
      });
    }
  } else {
    await prisma.myntraOrder.updateMany({
      where: { userId, sellerOrderId: { in: cleanIds } },
      data: {
        status: resolvedStatus,
      },
    });
  }

  return {
    updatedCount: cleanIds.length,
    status: cleanStatus,
    ...(Object.keys(picklistAssignments).length > 0
      ? { picklistAssignments }
      : {}),
    ...(Object.keys(acceptResponses).length > 0
      ? { acceptResponses }
      : {}),
  };
};

export const processMyntraPickingService = async (
  userId,
  { sellerOrderIds = [], tagLoopId = null, sellerInvoice = null }
) => {
  const cleanIds = Array.from(
    new Set(
      (Array.isArray(sellerOrderIds) ? sellerOrderIds : [])
        .map((id) => String(id || "").trim())
        .filter(Boolean)
    )
  );

  if (cleanIds.length === 0) {
    throw new Error("Please select at least one order to process.");
  }

  const connCtx = await getValidMyntraConnection(userId);

  const preOrders = await Promise.all(
    cleanIds.map(async (sellerOrderId) => {
      let fresh = null;
      let lastErr = null;
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          fresh = await callMyntraPartnerApi(
            connCtx,
            "GET",
            `/partner/v4/order/${encodeURIComponent(sellerOrderId)}`
          );
          break;
        } catch (err) {
          lastErr = err;
          await new Promise((r) => setTimeout(r, 250));
        }
      }

      const existingRow = await prisma.myntraOrder.findUnique({
        where: { userId_sellerOrderId: { userId, sellerOrderId } },
      });

      if (fresh) {
        const extracted = extractOrderFields(fresh);
        const mergedRaw = {
          ...(existingRow?.rawPayload && typeof existingRow.rawPayload === "object"
            ? existingRow.rawPayload
            : {}),
          ...fresh,
          ...(isOrderTagLoopRequired(existingRow?.rawPayload)
            ? { tagLoopRequired: true }
            : {}),
        };
        return {
          sellerOrderId,
          sku: extracted.sku || existingRow?.sku || "—",
          warehouse: extracted.warehouse || existingRow?.warehouse || null,
          quantity: extracted.quantity || existingRow?.quantity || 1,
          packetId: extracted.packetId || existingRow?.packetId || null,
          trackingNumber:
            extracted.trackingNumber || existingRow?.trackingNumber || null,
          orderLineIds:
            extracted.orderLineIds?.length > 0
              ? extracted.orderLineIds
              : Array.isArray(existingRow?.orderLineIds)
                ? existingRow.orderLineIds
                : [],
          rawPayload: mergedRaw,
        };
      }

      if (!existingRow) {
        throw lastErr || new Error(`Order ${sellerOrderId} not found.`);
      }
      return {
        sellerOrderId,
        sku: existingRow.sku || "—",
        warehouse: existingRow.warehouse || null,
        quantity: existingRow.quantity || 1,
        packetId: existingRow.packetId || null,
        trackingNumber: existingRow.trackingNumber || null,
        orderLineIds: Array.isArray(existingRow.orderLineIds)
          ? existingRow.orderLineIds
          : [],
        rawPayload: existingRow.rawPayload || {},
      };
    })
  );

  const getRequiredTagCount = (ord) => {
    if (!isOrderTagLoopRequired(ord.rawPayload)) return 0;
    const qty = Number(ord.quantity);
    return Number.isFinite(qty) && qty > 0 ? Math.floor(qty) : 1;
  };

  const tagRequiredCount = preOrders.reduce(
    (sum, o) => sum + getRequiredTagCount(o),
    0
  );

  if (tagLoopId && tagRequiredCount > 0) {
    const availCount = await prisma.tag.count({
      where: {
        userId,
        loopId: String(tagLoopId),
        status: "AVAILABLE",
      },
    });
    if (availCount < tagRequiredCount) {
      throw new Error(
        `Not enough available tags in selected TagLoop (${availCount} available, ${tagRequiredCount} required).`
      );
    }
  }

  // Strict Myntra API sync for Move to Dispatch: Ready to Dispatch (RTD) -> Refresh -> Ready to Ship (RTS)
  const myntraSyncedMap = new Map();
  const rtsCalledTrackingNumbers = new Set();
  for (const order of preOrders) {
    let packetId = order.packetId || null;
    let trackingNumber = order.trackingNumber || null;
    let updatedLineIds = null;

    let rawLines = Array.isArray(order.orderLineIds) ? order.orderLineIds : [];
    const buildRtdLines = (lines) =>
      lines
        .filter((l) => {
          const lineId = l?.orderLineId || l?.id;
          const code = String(l?.status_code || "").toUpperCase();
          return lineId && code !== "PK" && code !== "SH";
        })
        .map((l) => {
          const base = {
            sellerOrderId: String(order.sellerOrderId).trim(),
            orderLineId: String(l?.orderLineId || l?.id || "").trim(),
          };
          if (sellerInvoice && sellerInvoice.invoiceNumber) {
            return {
              ...base,
              invoiceNumber: String(sellerInvoice.invoiceNumber).trim(),
              invoiceDate: String(sellerInvoice.invoiceDate || "").trim(),
              unitTotalAmount: Number(sellerInvoice.unitTotalAmount || 0),
              ...(Array.isArray(sellerInvoice.taxEntries) &&
                sellerInvoice.taxEntries.length > 0
                ? { taxEntries: sellerInvoice.taxEntries }
                : {}),
            };
          }
          return base;
        })
        .filter((l) => l.orderLineId);

    let rtdLines = buildRtdLines(rawLines);

    if (rtdLines.length === 0) {
      try {
        const fresh = await callMyntraPartnerApi(
          connCtx,
          "GET",
          `/partner/v4/order/${encodeURIComponent(order.sellerOrderId)}`
        );
        const extracted = extractOrderFields(fresh);
        packetId = extracted.packetId || packetId;
        trackingNumber = extracted.trackingNumber || trackingNumber;
        if (Array.isArray(extracted.orderLineIds) && extracted.orderLineIds.length > 0) {
          rawLines = extracted.orderLineIds;
          updatedLineIds = extracted.orderLineIds;
          rtdLines = buildRtdLines(rawLines);
        }
      } catch {
        // Keep existing order fields if Mockify GET refresh fails
      }
    }

    const alreadyPacked =
      Boolean(packetId || trackingNumber) ||
      rawLines.some((l) =>
        ["PK", "PACKED", "RTD", "RTS", "SH", "DL"].includes(
          String(l?.status_code || "").toUpperCase()
        )
      );

    if (rtdLines.length === 0 && !alreadyPacked) {
      const err = new Error(
        `[Myntra ReadyToDispatch] No eligible orderLineId found for ${order.sellerOrderId} to send to Myntra.`
      );
      err.statusCode = 400;
      throw err;
    }

    if (rtdLines.length > 0 && !alreadyPacked) {
      const resolvedWarehouse =
        (rawLines.length > 0 && rawLines[0]?.warehouse) || order.warehouse || null;
      if (!resolvedWarehouse) {
        const err = new Error(
          `[Myntra ReadyToDispatch] Warehouse is missing for ${order.sellerOrderId}.`
        );
        err.statusCode = 400;
        throw err;
      }

      const rtdPayload = {
        warehouse: resolvedWarehouse,
        orderLineEntries: rtdLines,
      };
      console.log("[Myntra ReadyToDispatch] Request:", JSON.stringify(rtdPayload));
      let rtdRes = null;
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          rtdRes = await callMyntraPartnerApi(
            connCtx,
            "PUT",
            "/partner/v4/order/readyToDispatch",
            rtdPayload
          );
          break;
        } catch (e) {
          const isTransient =
            attempt === 0 &&
            /Invalid SellerOrderId in request/i.test(String(e?.message || ""));
          if (isTransient) {
            await new Promise((r) => setTimeout(r, 300));
            continue;
          }
          e.message = `[Myntra ReadyToDispatch] ${e.message}`;
          throw e;
        }
      }
      const extractedRtd = extractOrderFields(rtdRes);
      packetId = extractedRtd.packetId || packetId;
      trackingNumber = extractedRtd.trackingNumber || trackingNumber;
    }

    try {
      const fresh = await callMyntraPartnerApi(
        connCtx,
        "GET",
        `/partner/v4/order/${encodeURIComponent(order.sellerOrderId)}`
      );
      const extracted = extractOrderFields(fresh);
      packetId = extracted.packetId || packetId;
      trackingNumber = extracted.trackingNumber || trackingNumber;
      updatedLineIds = extracted.orderLineIds || null;
    } catch {
      // Keep existing order fields if post-RTD GET refresh is unavailable
    }

    if (trackingNumber && !rtsCalledTrackingNumbers.has(trackingNumber)) {
      try {
        await callMyntraPartnerApi(
          connCtx,
          "PUT",
          `/partner/v4/trackingNumber/${encodeURIComponent(trackingNumber)}/readyToShip`,
          {}
        );
        rtsCalledTrackingNumbers.add(trackingNumber);
      } catch (e) {
        const msg = String(e?.message || "");
        if (!(alreadyPacked && /right status/i.test(msg))) {
          e.message = `[Myntra ReadyToShip] ${msg}`;
          throw e;
        }
      }
    }

    myntraSyncedMap.set(order.sellerOrderId, {
      packetId,
      trackingNumber,
      orderLineIds: updatedLineIds,
    });
  }

  const now = new Date();
  const assignedPairs = await prisma.$transaction(async (tx) => {
    const orders = await tx.myntraOrder.findMany({
      where: { userId, sellerOrderId: { in: cleanIds } },
      orderBy: { orderedOn: "asc" },
    });

    let availableTags = [];
    if (tagLoopId && tagRequiredCount > 0) {
      availableTags = await tx.tag.findMany({
        where: {
          userId,
          loopId: String(tagLoopId),
          status: "AVAILABLE",
        },
        orderBy: { tagNumber: "asc" },
        take: tagRequiredCount,
      });

      if (availableTags.length < tagRequiredCount) {
        throw new Error(
          `Not enough available tags in selected TagLoop (${availableTags.length} available, ${tagRequiredCount} required).`
        );
      }
    }

    const results = [];
    let tagIdx = 0;
    for (let i = 0; i < orders.length; i++) {
      const ord = orders[i];
      const needCount = getRequiredTagCount(ord);
      const orderTags =
        needCount > 0 ? availableTags.slice(tagIdx, tagIdx + needCount) : [];
      tagIdx += needCount;

      if (orderTags.length > 0) {
        await tx.tag.updateMany({
          where: { id: { in: orderTags.map((t) => t.id) } },
          data: {
            status: "USED",
            usedAt: now,
            orderId: ord.sellerOrderId,
          },
        });
      }

      const assignedTagList = orderTags.map((t) => t.tagNumber);
      const assignedTagStr = assignedTagList.join(", ");
      const synced = myntraSyncedMap.get(ord.sellerOrderId) || {};
      const nextPacketId = synced.packetId || ord.packetId || null;
      const nextTrackingNumber =
        synced.trackingNumber || ord.trackingNumber || null;

      const existingOrdRaw =
        ord.rawPayload && typeof ord.rawPayload === "object"
          ? ord.rawPayload
          : {};
      const nextRawPayload = {
        ...existingOrdRaw,
        ...(needCount > 0 && assignedTagStr
          ? {
              assignedTag: assignedTagStr,
              assignedTags: assignedTagList,
              ...(tagLoopId ? { assignedTagLoopId: String(tagLoopId) } : {}),
            }
          : {}),
      };

      await tx.myntraOrder.update({
        where: { id: ord.id },
        data: {
          packetId: nextPacketId,
          trackingNumber: nextTrackingNumber,
          rawPayload: nextRawPayload,
          ...(Array.isArray(synced.orderLineIds)
            ? { orderLineIds: synced.orderLineIds }
            : {}),
        },
      });

      results.push({
        order: {
          ...ord,
          packetId: nextPacketId,
          trackingNumber: nextTrackingNumber,
        },
        assignedTag: needCount > 0 ? assignedTagStr || null : null,
      });
    }

    return results;
  });

  const packetDocsCache = new Map();
  const getPacketDocs = async (packetId) => {
    if (!packetId) return { invoiceDoc: null, labelDoc: null };
    if (!packetDocsCache.has(packetId)) {
      packetDocsCache.set(
        packetId,
        Promise.all([
          callMyntraPartnerApiRaw(
            connCtx,
            "GET",
            `/partner/v4/packet/${encodeURIComponent(packetId)}/getDocument?type=invoice`
          ).catch(() => null),
          callMyntraPartnerApiRaw(
            connCtx,
            "GET",
            `/partner/v4/packet/${encodeURIComponent(packetId)}/shippingLabel`
          ).catch(() => null),
        ]).then(([invoiceDoc, labelDoc]) => ({ invoiceDoc, labelDoc }))
      );
    }
    return packetDocsCache.get(packetId);
  };

  const processedOrders = await Promise.all(
    assignedPairs.map(async ({ order, assignedTag }) => {
      const packetId = order.packetId || null;
      const trackingNumber = order.trackingNumber || null;
      const { invoiceDoc, labelDoc } = await getPacketDocs(packetId);

      return {
        sellerOrderId: order.sellerOrderId,
        sku: order.sku || "—",
        warehouse: order.warehouse || "WH1",
        quantity: order.quantity || 1,
        packetId,
        trackingNumber,
        assignedTag,
        invoiceDocument: invoiceDoc,
        shippingLabelDocument: labelDoc,
      };
    })
  );

  return {
    processedCount: processedOrders.length,
    processedOrders,
  };
};

export const fetchMyntraDocumentsService = async (
  userId,
  { sellerOrderIds = [] }
) => {
  const cleanIds = Array.from(
    new Set(
      (Array.isArray(sellerOrderIds) ? sellerOrderIds : [])
        .map((id) => String(id || "").trim())
        .filter(Boolean)
    )
  );

  if (cleanIds.length === 0) {
    throw new Error("No orders selected.");
  }

  const connCtx = await getValidMyntraConnection(userId);

  const results = await Promise.all(
    cleanIds.map(async (sellerOrderId) => {
      let fresh = null;
      let lastErr = null;
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          fresh = await callMyntraPartnerApi(
            connCtx,
            "GET",
            `/partner/v4/order/${encodeURIComponent(sellerOrderId)}`
          );
          break;
        } catch (err) {
          lastErr = err;
          await new Promise((r) => setTimeout(r, 200));
        }
      }

      const extracted = fresh ? extractOrderFields(fresh) : null;
      const existingRow =
        !extracted ||
        !extracted.packetId ||
        !extracted.trackingNumber ||
        !fresh?.assignedTag
          ? await prisma.myntraOrder.findUnique({
              where: { userId_sellerOrderId: { userId, sellerOrderId } },
            })
          : null;

      if (!extracted && !existingRow) {
        throw lastErr || new Error(`Order ${sellerOrderId} not found.`);
      }

      const packetId = extracted?.packetId || existingRow?.packetId || null;
      const trackingNumber =
        extracted?.trackingNumber || existingRow?.trackingNumber || null;

      let invoiceDoc = null;
      let labelDoc = null;

      if (packetId) {
        const [invRes, lblRes] = await Promise.all([
          callMyntraPartnerApiRaw(
            connCtx,
            "GET",
            `/partner/v4/packet/${encodeURIComponent(packetId)}/getDocument?type=invoice`
          ).catch(() => null),
          callMyntraPartnerApiRaw(
            connCtx,
            "GET",
            `/partner/v4/packet/${encodeURIComponent(packetId)}/shippingLabel`
          ).catch(() => null),
        ]);
        invoiceDoc = invRes;
        labelDoc = lblRes;
      }

      return {
        sellerOrderId,
        sku: extracted?.sku || existingRow?.sku || "—",
        warehouse: extracted?.warehouse || existingRow?.warehouse || null,
        quantity: extracted?.quantity || existingRow?.quantity || 1,
        packetId,
        trackingNumber,
        assignedTag:
          fresh?.assignedTag || existingRow?.rawPayload?.assignedTag || null,
        invoiceDocument: invoiceDoc,
        shippingLabelDocument: labelDoc,
      };
    })
  );

  return { orders: results };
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
  const target = await resolveWebhookTargetAccount(payload, queryUserId);
  if (!target) {
    return { stored: false, reason: "No matching connected Myntra account found." };
  }

  const existing = cleanPacketId
    ? await prisma.myntraOrder.findFirst({
      where: { userId: target.userId, packetId: cleanPacketId },
    })
    : null;

  if (existing) {
    const prevRaw =
      existing.rawPayload && typeof existing.rawPayload === "object"
        ? existing.rawPayload
        : {};
    const nextStatus =
      eventLower === "shipped" || eventLower === "delivered"
        ? "TRANSIT"
        : existing.status;
    const updated = await prisma.myntraOrder.update({
      where: { id: existing.id },
      data: {
        status: nextStatus,
        lastWebhookEvent: eventLower,
        rawPayload: {
          ...prevRaw,
          lastPacketEvent: eventLower,
          lastPacketPayload: payload,
        },
      },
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
      OR: [
        ...(sellerOrderId ? [{ sellerOrderId }] : []),
        ...(cleanPacketId ? [{ packetId: cleanPacketId }] : []),
      ],
    },
  });

  if (existing) {
    const prevRaw =
      existing.rawPayload && typeof existing.rawPayload === "object"
        ? existing.rawPayload
        : {};
    const updated = await prisma.myntraOrder.update({
      where: { id: existing.id },
      data: {
        lastWebhookEvent: eventType,
        rawPayload: {
          ...prevRaw,
          lastReturnId: cleanId,
          lastReturnEvent: eventType,
          lastReturnPayload: payload,
        },
      },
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
  const target = await resolveWebhookTargetAccount({}, queryUserId);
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
  const connCtx = await getValidMyntraConnection(userId, marketplaceAccountId);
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
  const connCtx = await getValidMyntraConnection(userId, marketplaceAccountId);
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
