import prisma from "../config/prisma.js";
import {
  getIstDate,
  calculateSeventhDay6Pm,
  updateBatchPrintedOrders,
} from "./flipcartBatch.repository.js";
import { getIO } from "../socket/socket.js";
import { validateAndSyncFlipcartAwbToVms } from "../services/crossModuleSync.service.js";

// In-memory mutex map to serialize concurrent print/save requests per user and AWB/OrderId
const saveLocks = new Map();

/**
 * Bulk upsert / save printed Flipkart orders for a user.
 * Sets 7 days expiration timestamp (expiresAt: 6:00 PM on the 7th day in IST).
 * Preserves packingScanStatus if already SCANNED unless explicitly reprinted.
 */
export const savePrintedFlipcartOrders = async (userId, orders, batchId) => {
  const now = new Date();
  const istNow = getIstDate(now);
  const expiresAt = calculateSeventhDay6Pm(now);

  let verifiedBatchId = null;
  if (batchId) {
    try {
      const batchRecord = await prisma.flipcartProcessBatch.findFirst({
        where: { id: String(batchId), userId },
        select: { id: true },
      });
      if (batchRecord) {
        verifiedBatchId = batchRecord.id;
      }
    } catch {
      verifiedBatchId = null;
    }
  }

  // Pre-fetch candidate records in one batch query
  const allCleanAwbs = [];
  const allCleanOrderIds = [];
  for (const item of orders) {
    const cleanOrderId = String(item.orderId || "").trim();
    const cleanAwb = String(item.awb || "").trim();
    if (cleanAwb && cleanAwb.length >= 6 && cleanAwb.toUpperCase() !== "N/A" && cleanAwb !== "-") {
      allCleanAwbs.push(cleanAwb);
    }
    if (cleanOrderId && cleanOrderId.toUpperCase() !== "N/A" && cleanOrderId !== "-") {
      allCleanOrderIds.push(cleanOrderId);
    }
  }

  let preloadedOrders = [];
  if (allCleanAwbs.length > 0 || allCleanOrderIds.length > 0) {
    const orConditions = [];
    if (allCleanAwbs.length > 0) {
      orConditions.push({ awb: { in: allCleanAwbs, mode: "insensitive" } });
    }
    if (allCleanOrderIds.length > 0) {
      orConditions.push({ orderId: { in: allCleanOrderIds, mode: "insensitive" } });
    }
    try {
      preloadedOrders = await prisma.flipcartOrder.findMany({
        where: {
          userId,
          OR: orConditions,
        },
        orderBy: [{ updatedAt: "desc" }, { createdAt: "desc" }],
      });
    } catch (e) {
      console.warn("Failed to prefetch existing flipcart orders in batch:", e);
    }
  }

  const results = [];
  const processedOrderKeys = new Set();

  for (const item of orders) {
    const cleanOrderId = String(item.orderId || "").trim();
    const cleanAwb = String(item.awb || "").trim();
    const cleanFsn = String(item.fsn || "").trim();
    const cleanSku = String(item.sku || "").trim();
    const cleanCustomer = String(item.customer || item.customerName || "").trim();
    const totalQuantity = Number(item.totalQuantity || item.quantity || 1);
    const isExplicitPrint = item.isExplicitPrint === true;

    const hasValidOrderId =
      cleanOrderId && cleanOrderId.toUpperCase() !== "N/A" && cleanOrderId !== "-";
    const hasValidAwb =
      cleanAwb && cleanAwb.length >= 6 && cleanAwb.toUpperCase() !== "N/A" && cleanAwb !== "-";

    if (!hasValidOrderId && !hasValidAwb) continue;

    const itemKey = hasValidAwb
      ? `AWB:${cleanAwb.toUpperCase()}`
      : `ORDER:${cleanOrderId.toUpperCase()}`;
    if (processedOrderKeys.has(itemKey)) continue;
    processedOrderKeys.add(itemKey);

    const lockKey = `${userId}:${itemKey}`;
    const previousLock = saveLocks.get(lockKey) || Promise.resolve();

    let releaseLock;
    const currentLock = new Promise((resolve) => {
      releaseLock = resolve;
    });
    saveLocks.set(lockKey, currentLock);

    try {
      await previousLock;

      // 1. Search for existing records strictly by AWB first
      let existingOrders = [];
      if (hasValidAwb) {
        existingOrders = preloadedOrders.filter((o) => {
          const dbAwb = (o.awb || "").trim().toLowerCase();
          if (dbAwb === cleanAwb.toLowerCase()) return true;
          const tokens = dbAwb.split(/[\r\n]+|\s+\/\s+|\s*,\s*|\s+/).map((t) => t.trim().toLowerCase());
          return tokens.includes(cleanAwb.toLowerCase());
        });

        if (existingOrders.length === 0) {
          const orConditions = [{ awb: { equals: cleanAwb, mode: "insensitive" } }];
          if (cleanAwb.length >= 8) {
            orConditions.push({ awb: { contains: cleanAwb, mode: "insensitive" } });
          }

          const candidates = await prisma.flipcartOrder.findMany({
            where: {
              userId,
              OR: orConditions,
            },
            orderBy: [{ updatedAt: "desc" }, { createdAt: "desc" }],
          });

          existingOrders = candidates.filter((o) => {
            const dbAwb = (o.awb || "").trim().toLowerCase();
            if (dbAwb === cleanAwb.toLowerCase()) return true;
            const tokens = dbAwb.split(/[\r\n]+|\s+\/\s+|\s*,\s*|\s+/).map((t) => t.trim().toLowerCase());
            return tokens.includes(cleanAwb.toLowerCase());
          });
        }
      }

      // 2. Fallback to Order ID only if no record found by AWB
      if (existingOrders.length === 0 && hasValidOrderId) {
        existingOrders = preloadedOrders.filter((o) => {
          const dbOrder = (o.orderId || "").trim().toLowerCase();
          const dbAwb = (o.awb || "").trim().toUpperCase();
          const isAwbEmpty = !dbAwb || dbAwb === "N/A" || dbAwb === "-";
          return dbOrder === cleanOrderId.toLowerCase() && isAwbEmpty;
        });

        if (existingOrders.length === 0) {
          existingOrders = await prisma.flipcartOrder.findMany({
            where: {
              userId,
              orderId: { equals: cleanOrderId, mode: "insensitive" },
              awb: { in: ["N/A", "-", ""] },
            },
            orderBy: [{ updatedAt: "desc" }, { createdAt: "desc" }],
          });
        }
      }

      await prisma.$transaction(async (tx) => {
        if (existingOrders && existingOrders.length > 0) {
          const primaryRecord = existingOrders[0];

          if (existingOrders.length > 1) {
            const duplicateIds = existingOrders.slice(1).map((o) => o.id);
            try {
              await tx.flipcartOrder.deleteMany({
                where: { id: { in: duplicateIds } },
              });
            } catch (delErr) {
              console.warn("Failed to delete legacy duplicate flipcartOrder records:", delErr);
            }
          }

          const targetStatus = isExplicitPrint
            ? "PENDING"
            : primaryRecord.packingScanStatus || "PENDING";

          const updated = await tx.flipcartOrder.update({
            where: { id: primaryRecord.id },
            data: {
              orderId: hasValidOrderId ? cleanOrderId : primaryRecord.orderId,
              awb: hasValidAwb ? cleanAwb : primaryRecord.awb,
              fsn: cleanFsn && cleanFsn !== "N/A" && cleanFsn !== "—" ? cleanFsn : primaryRecord.fsn,
              sku: cleanSku && cleanSku !== "N/A" ? cleanSku : primaryRecord.sku,
              customer:
                cleanCustomer && cleanCustomer !== "N/A" ? cleanCustomer : primaryRecord.customer,
              totalQuantity: totalQuantity > 0 ? totalQuantity : primaryRecord.totalQuantity,
              packingScanStatus: targetStatus,
              batchId: verifiedBatchId || primaryRecord.batchId || null,
              createdAt: isExplicitPrint ? istNow : primaryRecord.createdAt,
              updatedAt: istNow,
              expiresAt,
            },
          });
          results.push(updated);

          const cacheIdx = preloadedOrders.findIndex((o) => o.id === updated.id);
          if (cacheIdx >= 0) {
            preloadedOrders[cacheIdx] = updated;
          } else {
            preloadedOrders.push(updated);
          }
        } else {
          try {
            const created = await tx.flipcartOrder.create({
              data: {
                userId,
                orderId: cleanOrderId || "N/A",
                awb: cleanAwb || "N/A",
                fsn: cleanFsn && cleanFsn !== "—" ? cleanFsn : "N/A",
                sku: cleanSku || "N/A",
                customer: cleanCustomer || "N/A",
                totalQuantity: totalQuantity > 0 ? totalQuantity : 1,
                packingScanStatus: "PENDING",
                batchId: verifiedBatchId || null,
                createdAt: istNow,
                updatedAt: istNow,
                expiresAt,
              },
            });
            results.push(created);
            preloadedOrders.push(created);
          } catch (createErr) {
            console.warn("Failed to create new FlipcartOrder record:", createErr.message);
          }
        }
      });
    } finally {
      releaseLock?.();
      if (saveLocks.get(lockKey) === currentLock) {
        saveLocks.delete(lockKey);
      }
    }
  }

  // Update summary printed counts for the batch
  if (verifiedBatchId) {
    try {
      await updateBatchPrintedOrders(userId, verifiedBatchId);
    } catch (e) {
      console.warn("Failed to update flipcart batch summary printed orders:", e.message);
    }
  }

  // Real-time Socket.IO synchronization: emit flipcartOrderPrinted to user room
  if (results.length > 0) {
    try {
      const payload = {
        userId,
        batchId: verifiedBatchId,
        count: results.length,
        awbs: results.map((o) => o.awb),
        orders: results,
      };
      getIO()
        .to(`user:${userId}`)
        .emit("flipcartOrderPrinted", payload);
      console.log(`📡 [Socket] Emitted flipcartOrderPrinted to user:${userId} (${results.length} orders)`);
    } catch (e) {
      console.warn("Failed to emit flipcartOrderPrinted socket event:", e);
    }
  }

  return {
    count: results.length,
    orders: results,
  };
};

/**
 * Get Flipkart orders with filters, search, and pagination
 */
export const getFlipcartOrders = async (userId, options = {}) => {
  const {
    page = 1,
    limit = 50,
    search = "",
    packingScanStatus = "ALL",
    date,
    startDate,
    endDate,
    batchId,
  } = options;

  const pageNum = Math.max(1, parseInt(page, 10));
  const limitNum = Math.min(100, Math.max(1, parseInt(limit, 10)));
  const skip = (pageNum - 1) * limitNum;

  let dateFilter = null;
  if (date) {
    const parts = String(date).split("-").map(Number);
    if (parts.length === 3 && !parts.some(isNaN)) {
      const [year, month, day] = parts;
      const startUtc = new Date(Date.UTC(year, month - 1, day, 0, 0, 0, 0));
      const endUtc = new Date(Date.UTC(year, month - 1, day, 23, 59, 59, 999));
      dateFilter = {
        gte: startUtc,
        lte: endUtc,
      };
    } else {
      const parsed = new Date(date);
      dateFilter = {
        gte: new Date(new Date(parsed).setHours(0, 0, 0, 0)),
        lte: new Date(new Date(parsed).setHours(23, 59, 59, 999)),
      };
    }
  } else if (startDate || endDate) {
    dateFilter = {};
    if (startDate) dateFilter.gte = new Date(startDate);
    if (endDate) dateFilter.lte = new Date(endDate);
  }

  const baseWhere = {
    userId,
    ...(batchId ? { batchId } : {}),
    ...(dateFilter ? { createdAt: dateFilter } : {}),
  };

  const where = {
    ...baseWhere,
    ...(packingScanStatus && packingScanStatus !== "ALL"
      ? { packingScanStatus }
      : {}),
    ...(search && search.trim() !== ""
      ? {
          OR: [
            { orderId: { contains: search.trim(), mode: "insensitive" } },
            { awb: { contains: search.trim(), mode: "insensitive" } },
            { fsn: { contains: search.trim(), mode: "insensitive" } },
            { sku: { contains: search.trim(), mode: "insensitive" } },
            { customer: { contains: search.trim(), mode: "insensitive" } },
          ],
        }
      : {}),
  };

  const [orders, total, pendingCount, scannedCount] = await Promise.all([
    prisma.flipcartOrder.findMany({
      where,
      orderBy: [
        { packingScanStatus: "asc" }, // "PENDING" appears before "SCANNED"
        { updatedAt: "desc" },
        { createdAt: "desc" },
      ],
      skip,
      take: limitNum,
    }),
    prisma.flipcartOrder.count({ where }),
    prisma.flipcartOrder.count({
      where: {
        ...baseWhere,
        packingScanStatus: "PENDING",
      },
    }),
    prisma.flipcartOrder.count({
      where: {
        ...baseWhere,
        packingScanStatus: "SCANNED",
      },
    }),
  ]);

  return {
    orders,
    total,
    summary: {
      total: pendingCount + scannedCount,
      pending: pendingCount,
      scanned: scannedCount,
    },
    page: pageNum,
    totalPages: Math.ceil(total / limitNum) || 1,
  };
};

/**
 * Update packingScanStatus strictly by Flipkart AWB tracking barcode
 */
export const updatePackingScanStatusByAwb = async (userId, awb, status = "SCANNED") => {
  const cleanAwb = (awb || "").trim();
  if (!cleanAwb || cleanAwb.toUpperCase() === "N/A" || cleanAwb === "-") return null;

  // STRICT REQUIREMENT: Only Flipkart AWB tracking barcodes are valid!
  // Reject Flipkart Order ID pattern (e.g. starts with OD...)
  if (/^OD\d+$/i.test(cleanAwb)) {
    return { isOrderId: true, orderId: cleanAwb };
  }

  // 1. Find all matching orders (case-insensitive exact match or contains match)
  const orConditions = [
    { awb: { equals: cleanAwb, mode: "insensitive" } },
  ];
  if (cleanAwb.length >= 8) {
    orConditions.push({ awb: { contains: cleanAwb, mode: "insensitive" } });
  }

  const candidates = await prisma.flipcartOrder.findMany({
    where: {
      userId,
      OR: orConditions,
    },
    orderBy: [
      { updatedAt: "desc" },
      { createdAt: "desc" },
    ],
  });

  // Strict token matching to avoid substring clashes
  const matchingOrders = candidates.filter((o) => {
    const dbAwb = (o.awb || "").trim().toLowerCase();
    if (dbAwb === cleanAwb.toLowerCase()) return true;
    const tokens = dbAwb.split(/[\r\n]+|\s+\/\s+|\s*,\s*|\s+/).map((t) => t.trim().toLowerCase());
    return tokens.includes(cleanAwb.toLowerCase());
  });

  if (!matchingOrders || matchingOrders.length === 0) return null;

  // If duplicate records exist in the database from past runs, maintain one primary record
  let order = matchingOrders[0];
  if (matchingOrders.length > 1) {
    const alreadyScannedRecord = matchingOrders.find((o) => o.packingScanStatus === "SCANNED");
    if (alreadyScannedRecord) {
      order = alreadyScannedRecord;
    }
    const duplicateIds = matchingOrders.filter((o) => o.id !== order.id).map((o) => o.id);
    if (duplicateIds.length > 0) {
      try {
        await prisma.flipcartOrder.deleteMany({
          where: { id: { in: duplicateIds } },
        });
      } catch (delErr) {
        console.warn("Failed to delete duplicate flipcartOrder records during scan:", delErr);
      }
    }
  }

  // If already scanned, return alreadyScanned
  if (order.packingScanStatus === status) {
    return { alreadyScanned: true, order };
  }

  // Validate that a VMS recording exists for this AWB ID!
  // If no VMS recording exists, do NOT mark order as scanned and return explicit error
  const vmsValidation = await validateAndSyncFlipcartAwbToVms({ userId, awb: cleanAwb });
  if (!vmsValidation.success && vmsValidation.noVms) {
    return { noVms: true, message: "No VMS found for this AWB ID." };
  }

  const updated = await prisma.flipcartOrder.update({
    where: { id: order.id },
    data: {
      packingScanStatus: status,
      updatedAt: getIstDate(new Date()),
    },
  });

  return updated;
};

/**
 * Update packingScanStatus by ID
 */
export const updatePackingScanStatusById = async (userId, id, status = "SCANNED") => {
  const order = await prisma.flipcartOrder.findFirst({
    where: { id, userId },
  });

  if (!order) return null;

  if (status === "SCANNED") {
    if (order.packingScanStatus === "SCANNED") {
      return { alreadyScanned: true, order };
    }

    const cleanAwb = (order.awb || "").trim();
    if (cleanAwb && cleanAwb.toUpperCase() !== "N/A" && cleanAwb !== "-") {
      const vmsValidation = await validateAndSyncFlipcartAwbToVms({ userId, awb: cleanAwb });
      if (!vmsValidation.success && vmsValidation.noVms) {
        return { noVms: true, message: "No VMS found for this AWB ID." };
      }
    }
  }

  return prisma.flipcartOrder.update({
    where: { id },
    data: {
      packingScanStatus: status,
      updatedAt: getIstDate(new Date()),
    },
  });
};

/**
 * Delete expired Flipkart orders (older than expiresAt)
 */
export const deleteExpiredFlipcartOrders = async () => {
  const istNow = getIstDate(new Date());
  return await prisma.flipcartOrder.deleteMany({
    where: {
      expiresAt: { lte: istNow },
    },
  });
};
