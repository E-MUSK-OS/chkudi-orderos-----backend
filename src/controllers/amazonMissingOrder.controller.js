import crypto from "crypto";
import prisma from "../config/prisma.js";

/**
 * Get Amazon missing orders for the authenticated user
 * GET /api/v1/amazon-orders/missing-orders
 */
export const getMissingOrdersController = async (req, res, next) => {
  try {
    const userId = req.user.id;
    const search = String(req.query.search || "").trim();

    if (prisma.amazonMissingOrder) {
      const where = {
        userId,
        ...(search
          ? {
              OR: [
                { orderId: { contains: search, mode: "insensitive" } },
                { awb: { contains: search, mode: "insensitive" } },
                { invoice: { contains: search, mode: "insensitive" } },
                { sellerSku: { contains: search, mode: "insensitive" } },
                { customer: { contains: search, mode: "insensitive" } },
              ],
            }
          : {}),
      };

      const orders = await prisma.amazonMissingOrder.findMany({
        where,
        orderBy: { createdAt: "desc" },
      });

      return res.status(200).json({
        success: true,
        data: orders,
      });
    }

    // Fallback if Prisma Client hasn't been regenerated yet while server is running
    const like = `%${search}%`;
    const orders = search
      ? await prisma.$queryRaw`
          SELECT * FROM "Amazon_MissingOrders"
          WHERE "userId" = ${userId}
            AND (
              "orderId" ILIKE ${like}
              OR "awb" ILIKE ${like}
              OR "invoice" ILIKE ${like}
              OR "sellerSku" ILIKE ${like}
              OR "customer" ILIKE ${like}
            )
          ORDER BY "createdAt" DESC
        `
      : await prisma.$queryRaw`
          SELECT * FROM "Amazon_MissingOrders"
          WHERE "userId" = ${userId}
          ORDER BY "createdAt" DESC
        `;

    return res.status(200).json({
      success: true,
      data: orders,
    });
  } catch (err) {
    next(err);
  }
};

/**
 * Save identified missing Amazon orders into Amazon_MissingOrders (additive, no data loss)
 * POST /api/v1/amazon-orders/missing-orders
 */
export const saveMissingOrdersController = async (req, res, next) => {
  try {
    const userId = req.user.id;
    const { orders, batchId } = req.body;

    if (!Array.isArray(orders)) {
      return res.status(400).json({
        success: false,
        message: "orders array is required",
      });
    }

    if (orders.length === 0) {
      return res.status(200).json({
        success: true,
        message: "No missing orders to store.",
        data: { count: 0 },
      });
    }

    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    const now = new Date();

    // Load existing keys for this user to avoid inserting duplicate (orderId, awb) rows
    const existingRows = prisma.amazonMissingOrder
      ? await prisma.amazonMissingOrder.findMany({
          where: { userId },
          select: { orderId: true, awb: true },
        })
      : await prisma.$queryRaw`
          SELECT "orderId", "awb" FROM "Amazon_MissingOrders" WHERE "userId" = ${userId}
        `;

    const existingKeys = new Set(
      existingRows.map(
        (r) =>
          `${String(r.orderId || "").trim().toUpperCase()}__${String(r.awb || "").trim().toUpperCase()}`
      )
    );

    const toInsert = [];
    for (const item of orders) {
      const orderId = String(item.orderId || "-").trim();
      const awb = String(item.awb || "-").trim();
      const key = `${orderId.toUpperCase()}__${awb.toUpperCase()}`;
      if (existingKeys.has(key)) continue;
      existingKeys.add(key);

      toInsert.push({
        id: crypto.randomUUID(),
        invoice: String(item.invoice || "-").trim(),
        orderId,
        awb,
        asin: String(item.asin || "-").trim(),
        sellerSku: String(item.sellerSku || "-").trim(),
        customer: String(item.customer || "-").trim(),
        packingScanStatus: String(item.packingScanStatus || "PENDING").trim(),
        userId,
        createdAt: now,
        updatedAt: now,
        expiresAt,
        batchId: batchId ? String(batchId) : null,
      });
    }

    if (toInsert.length > 0) {
      if (prisma.amazonMissingOrder) {
        await prisma.amazonMissingOrder.createMany({ data: toInsert });
      } else {
        for (const row of toInsert) {
          await prisma.$executeRaw`
            INSERT INTO "Amazon_MissingOrders" (
              "id", "invoice", "orderId", "awb", "asin", "sellerSku", "customer",
              "packingScanStatus", "userId", "createdAt", "updatedAt", "expiresAt", "batchId"
            ) VALUES (
              ${row.id}, ${row.invoice}, ${row.orderId}, ${row.awb}, ${row.asin}, ${row.sellerSku}, ${row.customer},
              ${row.packingScanStatus}, ${row.userId}, ${row.createdAt}, ${row.updatedAt}, ${row.expiresAt}, ${row.batchId}
            )
          `;
        }
      }
    }

    return res.status(201).json({
      success: true,
      message: `Stored ${toInsert.length} missing order(s) in Amazon_MissingOrders.`,
      data: { count: toInsert.length, skippedDuplicates: orders.length - toInsert.length },
    });
  } catch (err) {
    next(err);
  }
};

/**
 * Delete a single missing order owned by the current user
 * DELETE /api/v1/amazon-orders/missing-orders/:id
 */
export const deleteMissingOrderController = async (req, res, next) => {
  try {
    const userId = req.user.id;
    const { id } = req.params;

    if (prisma.amazonMissingOrder) {
      await prisma.amazonMissingOrder.deleteMany({
        where: { id, userId },
      });
    } else {
      await prisma.$executeRaw`
        DELETE FROM "Amazon_MissingOrders" WHERE "id" = ${id} AND "userId" = ${userId}
      `;
    }

    return res.status(200).json({
      success: true,
      message: "Missing order removed.",
    });
  } catch (err) {
    next(err);
  }
};

/**
 * Clear all missing orders owned by the current user
 * DELETE /api/v1/amazon-orders/missing-orders
 */
export const clearMissingOrdersController = async (req, res, next) => {
  try {
    const userId = req.user.id;

    if (prisma.amazonMissingOrder) {
      await prisma.amazonMissingOrder.deleteMany({
        where: { userId },
      });
    } else {
      await prisma.$executeRaw`
        DELETE FROM "Amazon_MissingOrders" WHERE "userId" = ${userId}
      `;
    }

    return res.status(200).json({
      success: true,
      message: "Cleared missing orders.",
    });
  } catch (err) {
    next(err);
  }
};
