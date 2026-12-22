import prisma from "../config/prisma.js";
import { createNotificationService } from "./notification.service.js";
import { getWorkspaceStockVariationThreshold } from "./clientConfiguration.service.js";
import { getPendingVariationApprovalsService } from "./stockVariationApproval.service.js";

/**
 * Resolves the workspace SuperAdmin ID and all active ADMIN user IDs under that SuperAdmin.
 */
const getSuperAdminAndAdminIds = async (superAdminId) => {
  if (!superAdminId) return [];

  const admins = await prisma.user.findMany({
    where: {
      role: "ADMIN",
      isActive: true,
      OR: [
        { createdById: superAdminId },
        { userMapping: { superAdminId } },
        { userMapping: { adminId: superAdminId } },
      ],
    },
    select: { id: true },
  });

  return Array.from(new Set([superAdminId, ...admins.map((a) => a.id)]));
};

/**
 * Sends a notification to all specified recipient user IDs.
 */
const notifyUsers = async (userIds, payload) => {
  await Promise.all(
    userIds.map((userId) =>
      createNotificationService({
        userId,
        ...payload,
      })
    )
  );
};

export const checkInventoryNotifications = async (inventory) => {
  const stock = inventory.availableStock;

  const productName = inventory.productVariant.product.productName;
  const variantSku = inventory.productVariant.variantSku;

  // ======================================================
  // Reset Notification Level
  // ======================================================

  let newLevel = inventory.lastNotificationLevel;

  if (stock > 10) {
    newLevel = null;
  } else if (stock > 0) {
    if (inventory.lastNotificationLevel === 0) {
      newLevel = 10;
    }
  }

  // ======================================================
  // Out Of Stock (<= 0) -> Notify SuperAdmin & all Admins
  // ======================================================

  if (stock <= 0) {
    const recipientIds = await getSuperAdminAndAdminIds(inventory.userId);
    await notifyUsers(recipientIds, {
      title: "Out of Stock",
      message: `${productName} (${variantSku}) is out of stock (0 remaining).`,
      type: "INVENTORY",
      priority: "CRITICAL",
      entityId: inventory.id,
      entityType: "PRODUCT_INVENTORY",
    });

    return {
      lastNotificationLevel: 0,
    };
  }

  // ======================================================
  // Critical Low Stock (1..10) -> Notify SuperAdmin & all Admins
  // ======================================================

  if (stock > 0 && stock <= 10) {
    const recipientIds = await getSuperAdminAndAdminIds(inventory.userId);
    await notifyUsers(recipientIds, {
      title: "Critical Low Stock",
      message: `${productName} (${variantSku}) stock is low (${stock} remaining, 10 or less).`,
      type: "INVENTORY",
      priority: "HIGH",
      entityId: inventory.id,
      entityType: "PRODUCT_INVENTORY",
    });

    return {
      lastNotificationLevel: 10,
    };
  }

  // ======================================================
  // Only Reset Level
  // ======================================================

  if (newLevel !== inventory.lastNotificationLevel) {
    return {
      lastNotificationLevel: newLevel,
    };
  }

  return null;
};

function formatDurationText(totalSeconds) {
  const s = Math.max(0, Math.floor(Number(totalSeconds) || 0));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  if (hrs > 0) return `${hrs}h ${mins}m ${secs}s`;
  if (mins > 0) return `${mins}m ${secs}s`;
  return `${secs}s`;
}

function formatIstDateTime(value) {
  if (!value) return "-";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "-";
  return d.toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

/**
 * Sends 2 summary notifications to SuperAdmin & all Admins when a stock counting session completes:
 * 1. Combined summary of all Out of Stock, Critical Stock, and Low Stock items.
 * 2. Who counted, start time, completion time, duration, and products counted.
 */
export const sendStockCountCompletionNotifications = async (ownerId, session) => {
  const recipientIds = await getSuperAdminAndAdminIds(ownerId);
  if (recipientIds.length === 0) return;

  const staffRows = await prisma.user.findUnique({
    where: { id: session.staffUserId },
    select: { fullName: true, firstName: true, lastName: true, username: true, email: true },
  });
  const staffName =
    staffRows?.fullName?.trim() ||
    [staffRows?.firstName, staffRows?.lastName].filter(Boolean).join(" ").trim() ||
    staffRows?.username ||
    staffRows?.email ||
    "User";

  const inventories = await prisma.productInventory.findMany({
    where: {
      userId: ownerId,
      ...(session.warehouseId ? { warehouseId: session.warehouseId } : {}),
    },
    select: {
      productVariantId: true,
      availableStock: true,
      totalStock: true,
      reorderLevel: true,
      productVariant: {
        select: {
          variantSku: true,
        },
      },
    },
  });

  const variationThreshold = await getWorkspaceStockVariationThreshold(ownerId);
  const countedVariantSet = new Set(
    Array.isArray(session.countedVariantIds) ? session.countedVariantIds : [],
  );

  const outOfStockSkus = [];
  const criticalSkus = [];
  const lowStockSkus = [];
  const variationItems = [];

  for (const inv of inventories) {
    const qty = Number(inv.availableStock ?? 0);
    const sheetStock = Number(inv.totalStock ?? 0);
    const reorder = Number(inv.reorderLevel ?? 0);
    const sku = inv.productVariant?.variantSku || "SKU";

    if (qty <= 0) {
      outOfStockSkus.push(`${sku} (0)`);
    } else if (qty <= 10) {
      criticalSkus.push(`${sku} (${qty})`);
    } else if (reorder > 10 && qty <= reorder) {
      lowStockSkus.push(`${sku} (${qty})`);
    }

    if (variationThreshold > 0 && countedVariantSet.has(inv.productVariantId)) {
      const diff = qty - sheetStock;
      if (Math.abs(diff) >= variationThreshold) {
        const diffLabel = diff > 0 ? `+${diff}` : `${diff}`;
        variationItems.push(
          `${sku} (Sheet: ${sheetStock}, Counted: ${qty}, Diff: ${diffLabel})`,
        );
      }
    }
  }

  const totalAlerts = outOfStockSkus.length + criticalSkus.length + lowStockSkus.length;
  const previewItems = [...outOfStockSkus, ...criticalSkus, ...lowStockSkus].slice(0, 6);
  const summaryMessage =
    totalAlerts === 0
      ? `Stock count completed by ${staffName}. All products have healthy stock levels.`
      : `Out of Stock: ${outOfStockSkus.length}, Critical Stock (1-10): ${criticalSkus.length}, Low Stock: ${lowStockSkus.length}. Items: ${previewItems.join(", ")}${totalAlerts > 6 ? ` +${totalAlerts - 6} more` : ""}.`;

  const alertPriority =
    outOfStockSkus.length > 0 ? "CRITICAL" : criticalSkus.length > 0 ? "HIGH" : "MEDIUM";

  await notifyUsers(recipientIds, {
    title: "Stock Alert Summary (After Count)",
    message: summaryMessage,
    type: "INVENTORY",
    priority: alertPriority,
    entityId: session.id,
    entityType: "STOCK_COUNT_SUMMARY",
  });

  const startStr = formatIstDateTime(session.startedAt);
  const endStr = formatIstDateTime(session.completedAt);
  const durationStr = formatDurationText(session.durationSeconds);
  const whLabel = session.warehouseName ? ` (${session.warehouseName})` : "";

  await notifyUsers(recipientIds, {
    title: "Stock Counting Completed",
    message: `${staffName}${whLabel} started stock counting at ${startStr} and completed at ${endStr}. Duration: ${durationStr}, Products counted: ${session.productsCounted}.`,
    type: "INVENTORY",
    priority: "MEDIUM",
    entityId: session.id,
    entityType: "STOCK_COUNT_SESSION",
  });

  if (variationThreshold > 0) {
    try {
      const pendingApprovals = await getPendingVariationApprovalsService(ownerId);
      for (const app of pendingApprovals) {
        if (countedVariantSet.has(app.productVariantId)) {
          const diffLabel = app.difference > 0 ? `+${app.difference}` : `${app.difference}`;
          const sku = app.sku || "SKU";
          const entry = `${sku} (Sheet: ${app.sheetStock}, Requested: ${app.requestedStock}, Diff: ${diffLabel} — Pending Approval)`;
          if (!variationItems.some((item) => item.startsWith(`${sku} (`))) {
            variationItems.push(entry);
          }
        }
      }
    } catch (err) {
      console.error("Failed to include pending variation approvals in notification:", err);
    }
  }

  if (variationItems.length > 0) {
    const previewVariation = variationItems.slice(0, 6);
    await notifyUsers(recipientIds, {
      title: `Stock Variation Alert (±${variationThreshold})`,
      message: `${staffName}${whLabel} completed stock count with ${variationItems.length} item(s) having variation >= ${variationThreshold} vs Sheet Current Stock: ${previewVariation.join("; ")}${variationItems.length > 6 ? ` +${variationItems.length - 6} more` : ""}.`,
      type: "INVENTORY",
      priority: "HIGH",
      entityId: session.id,
      entityType: "STOCK_COUNT_VARIATION",
    });
  }
};