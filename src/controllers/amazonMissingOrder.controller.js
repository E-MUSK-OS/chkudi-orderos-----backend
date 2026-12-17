import crypto from "crypto";
import { Prisma } from "@prisma/client";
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

      if (orders.length > 0 && orders[0].missingFrom === undefined) {
        try {
          const ids = orders.map((o) => o.id);
          const rows = await prisma.$queryRaw`
            SELECT id, "missingFrom" FROM "Amazon_MissingOrders" WHERE id = ANY(${ids}::text[])
          `;
          const map = new Map(rows.map((r) => [r.id, r.missingFrom || "Database"]));
          for (const o of orders) {
            o.missingFrom = map.get(o.id) || "Database";
          }
        } catch {
          for (const o of orders) {
            o.missingFrom = o.missingFrom || "Database";
          }
        }
      }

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

    // Load existing keys for this user to avoid inserting duplicate (orderId, awb, missingFrom) rows
    const existingRows = await prisma.$queryRaw`
      SELECT "orderId", "awb", "missingFrom" FROM "Amazon_MissingOrders" WHERE "userId" = ${userId}
    `;

    const existingKeys = new Set(
      existingRows.map(
        (r) =>
          `${String(r.orderId || "").trim().toUpperCase()}__${String(r.awb || "").trim().toUpperCase()}__${String(r.missingFrom || "Database").trim().toUpperCase()}`
      )
    );

    const toInsert = [];
    for (const item of orders) {
      const orderId = String(item.orderId || "-").trim();
      const awb = String(item.awb || "-").trim();
      const missingFrom = String(item.missingFrom || "Database").trim() || "Database";
      const key = `${orderId.toUpperCase()}__${awb.toUpperCase()}__${missingFrom.toUpperCase()}`;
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
        missingFrom,
        userId,
        createdAt: now,
        updatedAt: now,
        expiresAt,
        batchId: batchId ? String(batchId) : null,
      });
    }

    if (toInsert.length > 0) {
      if (prisma.amazonMissingOrder) {
        await prisma.amazonMissingOrder.createMany({
          data: toInsert,
          skipDuplicates: true,
        });
      } else {
        const CHUNK_SIZE = 200;
        for (let i = 0; i < toInsert.length; i += CHUNK_SIZE) {
          const chunk = toInsert.slice(i, i + CHUNK_SIZE);
          const values = chunk.map(
            (row) =>
              Prisma.sql`(${row.id}, ${row.invoice}, ${row.orderId}, ${row.awb}, ${row.asin}, ${row.sellerSku}, ${row.customer}, ${row.packingScanStatus}, ${row.missingFrom}, ${row.userId}, ${row.createdAt}, ${row.updatedAt}, ${row.expiresAt}, ${row.batchId})`
          );
          await prisma.$executeRaw`
            INSERT INTO "Amazon_MissingOrders" (
              "id", "invoice", "orderId", "awb", "asin", "sellerSku", "customer",
              "packingScanStatus", "missingFrom", "userId", "createdAt", "updatedAt", "expiresAt", "batchId"
            ) VALUES ${Prisma.join(values)}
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
