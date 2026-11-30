import prisma from "../config/prisma.js";
import { createNotificationService } from "./notification.service.js";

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