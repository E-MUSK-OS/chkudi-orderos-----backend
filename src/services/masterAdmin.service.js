import bcrypt from "bcrypt";
import prisma from "../config/prisma.js";
import { AppError } from "../utils/AppError.js";
import { generateAccessToken } from "../utils/jwt.js";
import { getIO } from "../socket/socket.js";
import { sendMail } from "../mailer/mailer.js";

const SUPERADMIN_ROLES = ["SUPERADMIN", "SUPER_ADMIN"];
const activeSupportSessions = new Map();

export const getSupportSessionStatus = (workspaceId) => {
  if (!workspaceId) return { active: false };
  return activeSupportSessions.get(String(workspaceId)) || { active: false };
};

export const endSupportSession = (workspaceId) => {
  if (!workspaceId) return;
  const key = String(workspaceId);
  activeSupportSessions.delete(key);
  try {
    getIO().to(`user:${key}`).emit("support:session_status", { active: false });
  } catch {}
};

const formatSuperAdmin = (u) => ({
  id: u.id,
  fullName: u.fullName,
  email: u.email,
  username: u.username,
  phone: u.phone,
  company: u.company,
  role: u.role,
  isActive: u.isActive,
  isVerified: u.isVerified,
  isLocked: u.isLocked,
  lockedAt: u.lockedAt,
  allowedPages: u.allowedPages || [],
  planName: u.planName || "Free",
  planExpiresAt: u.planExpiresAt,
  maxUsers: u.maxUsers,
  maxWarehouses: u.maxWarehouses,
  createdAt: u.createdAt,
  updatedAt: u.updatedAt,
});

export const getPlatformOverviewService = async () => {
  const now = new Date();
  const [
    totalSuperAdmins,
    activeSuperAdmins,
    lockedSuperAdmins,
    inactiveSuperAdmins,
    pendingApprovals,
    totalTeamUsers,
    totalOperators,
    activeSessions,
    totalProducts,
    totalVariants,
    totalMaterials,
    totalWarehouses,
    totalOrders,
    totalAmazonOrders,
    totalFlipkartOrders,
    totalMyntraOrders,
    totalSalesInvoices,
    totalPurchaseInvoices,
    totalVmsScans,
    recentSuperAdmins,
    planGroups,
  ] = await Promise.all([
    prisma.user.count({ where: { role: { in: SUPERADMIN_ROLES } } }),
    prisma.user.count({
      where: { role: { in: SUPERADMIN_ROLES }, isActive: true, isLocked: false },
    }),
    prisma.user.count({ where: { role: { in: SUPERADMIN_ROLES }, isLocked: true } }),
    prisma.user.count({ where: { role: { in: SUPERADMIN_ROLES }, isActive: false } }),
    prisma.user.count({
      where: { role: { in: SUPERADMIN_ROLES }, isActive: false, isLocked: false },
    }),
    prisma.user.count({ where: { role: { in: ["ADMIN", "USER"] } } }),
    prisma.operator.count(),
    prisma.userSession.count({
      where: { revokedAt: null, expiresAt: { gt: now } },
    }),
    prisma.product.count(),
    prisma.productVariant.count(),
    prisma.material.count(),
    prisma.warehouse.count({ where: { isActive: true } }),
    prisma.order.count(),
    prisma.amazonOrder.count(),
    prisma.flipkartOrder.count(),
    prisma.myntraOrder.count(),
    prisma.salesInvoice.count(),
    prisma.purchaseInvoice.count(),
    prisma.vMSScan.count(),
    prisma.user.findMany({
      where: { role: { in: SUPERADMIN_ROLES } },
      orderBy: { createdAt: "desc" },
      take: 5,
      select: {
        id: true,
        fullName: true,
        email: true,
        company: true,
        planName: true,
        isActive: true,
        isLocked: true,
        createdAt: true,
      },
    }),
    prisma.user.groupBy({
      by: ["planName"],
      where: { role: { in: SUPERADMIN_ROLES } },
      _count: { id: true },
    }),
  ]);

  return {
    kpis: {
      totalSuperAdmins,
      activeSuperAdmins,
      lockedSuperAdmins,
      inactiveSuperAdmins,
      pendingApprovals,
      totalTeamUsers,
      totalOperators,
      activeSessions,
      totalProducts,
      totalVariants,
      totalMaterials,
      totalWarehouses,
      totalOrders:
        totalOrders + totalAmazonOrders + totalFlipkartOrders + totalMyntraOrders,
      totalSalesInvoices,
      totalPurchaseInvoices,
      totalVmsScans,
    },
    recentSuperAdmins,
    planBreakdown: planGroups.map((g) => ({
      planName: g.planName || "Free",
      count: g._count.id,
    })),
  };
};

export const listSuperAdminsService = async ({
  search = "",
  status = "",
  plan = "",
  page = 1,
  limit = 20,
} = {}) => {
  const safePage = Math.max(1, Number(page) || 1);
  const safeLimit = Math.min(100, Math.max(1, Number(limit) || 20));
  const skip = (safePage - 1) * safeLimit;
  const q = String(search || "").trim();

  const where = {
    role: { in: SUPERADMIN_ROLES },
    ...(q
      ? {
          OR: [
            { fullName: { contains: q, mode: "insensitive" } },
            { email: { contains: q, mode: "insensitive" } },
            { username: { contains: q, mode: "insensitive" } },
            { phone: { contains: q, mode: "insensitive" } },
            { company: { contains: q, mode: "insensitive" } },
          ],
        }
      : {}),
    ...(status === "active" ? { isActive: true, isLocked: false } : {}),
    ...(status === "locked" ? { isLocked: true } : {}),
    ...(status === "inactive" ? { isActive: false } : {}),
    ...(status === "pending" ? { isActive: false, isLocked: false } : {}),
    ...(plan ? { planName: { equals: String(plan), mode: "insensitive" } } : {}),
  };

  const [users, total] = await Promise.all([
    prisma.user.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip,
      take: safeLimit,
    }),
    prisma.user.count({ where }),
  ]);

  const ids = users.map((u) => u.id);
  const now = new Date();

  const [
    teamCounts,
    productCounts,
    orderCounts,
    amazonCounts,
    flipkartCounts,
    myntraCounts,
    invoiceCounts,
    warehouseCounts,
    sessionStats,
  ] = ids.length
    ? await Promise.all([
        prisma.adminUserMapping.groupBy({
          by: ["superAdminId"],
          where: { superAdminId: { in: ids } },
          _count: { id: true },
        }),
        prisma.product.groupBy({
          by: ["userId"],
          where: { userId: { in: ids } },
          _count: { id: true },
        }),
        prisma.order.groupBy({
          by: ["userId"],
          where: { userId: { in: ids } },
          _count: { id: true },
        }),
        prisma.amazonOrder.groupBy({
          by: ["userId"],
          where: { userId: { in: ids } },
          _count: { id: true },
        }),
        prisma.flipkartOrder.groupBy({
          by: ["userId"],
          where: { userId: { in: ids } },
          _count: { id: true },
        }),
        prisma.myntraOrder.groupBy({
          by: ["userId"],
          where: { userId: { in: ids } },
          _count: { id: true },
        }),
        prisma.salesInvoice.groupBy({
          by: ["userId"],
          where: { userId: { in: ids } },
          _count: { id: true },
        }),
        prisma.warehouse.groupBy({
          by: ["userId"],
          where: { userId: { in: ids }, isActive: true },
          _count: { id: true },
        }),
        prisma.userSession.groupBy({
          by: ["userId"],
          where: { userId: { in: ids }, revokedAt: null, expiresAt: { gt: now } },
          _count: { id: true },
          _max: { lastActiveAt: true },
        }),
      ])
    : [[], [], [], [], [], [], [], [], []];

  const toMap = (rows, keyField) => {
    const m = new Map();
    for (const r of rows) {
      if (r[keyField]) m.set(r[keyField], r._count.id);
    }
    return m;
  };

  const teamMap = toMap(teamCounts, "superAdminId");
  const prodMap = toMap(productCounts, "userId");
  const ordMap = toMap(orderCounts, "userId");
  const amzMap = toMap(amazonCounts, "userId");
  const flpMap = toMap(flipkartCounts, "userId");
  const mynMap = toMap(myntraCounts, "userId");
  const invMap = toMap(invoiceCounts, "userId");
  const whMap = toMap(warehouseCounts, "userId");
  const sessMap = new Map(
    sessionStats.map((s) => [
      s.userId,
      { count: s._count.id, lastActiveAt: s._max.lastActiveAt },
    ])
  );

  const items = users.map((u) => {
    const sess = sessMap.get(u.id);
    return {
      ...formatSuperAdmin(u),
      stats: {
        teamCount: teamMap.get(u.id) || 0,
        productCount: prodMap.get(u.id) || 0,
        orderCount:
          (ordMap.get(u.id) || 0) +
          (amzMap.get(u.id) || 0) +
          (flpMap.get(u.id) || 0) +
          (mynMap.get(u.id) || 0),
        invoiceCount: invMap.get(u.id) || 0,
        warehouseCount: whMap.get(u.id) || 0,
        activeSessions: sess?.count || 0,
        lastActiveAt: sess?.lastActiveAt || null,
      },
    };
  });

  return {
    items,
    total,
    page: safePage,
    limit: safeLimit,
    totalPages: Math.max(1, Math.ceil(total / safeLimit)),
  };
};

export const createSuperAdminService = async (payload = {}) => {
  const fullName = String(payload.fullName || "").trim();
  const email = String(payload.email || "").trim().toLowerCase();
  const username = String(payload.username || "").trim() || email.split("@")[0];
  const password = String(payload.password || "");
  const phone = payload.phone ? String(payload.phone).trim() : null;
  const company = payload.company ? String(payload.company).trim() : null;

  if (!fullName || !email || !password) {
    throw new AppError("Full Name, Email, and Password are required.", 400);
  }
  if (password.length < 6) {
    throw new AppError("Password must be at least 6 characters.", 400);
  }

  const existing = await prisma.user.findFirst({
    where: { OR: [{ email }, { username }] },
    select: { id: true, email: true, username: true },
  });
  if (existing) {
    throw new AppError(
      existing.email === email
        ? "A user with this email already exists."
        : "A user with this username already exists.",
      409
    );
  }

  const hashedPassword = await bcrypt.hash(password, 10);
  const created = await prisma.user.create({
    data: {
      fullName,
      email,
      username,
      password: hashedPassword,
      phone,
      company,
      role: "SUPERADMIN",
      isActive: true,
      isVerified: true,
      isLocked: false,
      planName: payload.planName ? String(payload.planName).trim() : "Pro",
      planExpiresAt: payload.planExpiresAt ? new Date(payload.planExpiresAt) : null,
      maxUsers:
        payload.maxUsers !== undefined && payload.maxUsers !== ""
          ? Number(payload.maxUsers)
          : null,
      maxWarehouses:
        payload.maxWarehouses !== undefined && payload.maxWarehouses !== ""
          ? Number(payload.maxWarehouses)
          : null,
      allowedPages: Array.isArray(payload.allowedPages) ? payload.allowedPages : [],
    },
  });

  if (company) {
    await prisma.company
      .create({
        data: {
          userId: created.id,
          companyName: company,
          gstNumber: "",
          email,
          phone,
        },
      })
      .catch(() => {});
  }

  return formatSuperAdmin(created);
};

async function findSuperAdminOrThrow(id) {
  const user = await prisma.user.findFirst({
    where: { id, role: { in: SUPERADMIN_ROLES } },
  });
  if (!user) {
    throw new AppError("SuperAdmin account not found.", 404);
  }
  return user;
}

async function getWorkspaceAllUserIds(superAdminId) {
  const [mappings, ownedUsers] = await Promise.all([
    prisma.adminUserMapping.findMany({
      where: { superAdminId },
      select: { userId: true },
    }),
    prisma.user.findMany({
      where: { ownerId: superAdminId },
      select: { id: true },
    }),
  ]);
  return Array.from(
    new Set([
      superAdminId,
      ...mappings.map((m) => m.userId),
      ...ownedUsers.map((u) => u.id),
    ])
  );
}

export const updateSuperAdminStatusService = async (
  id,
  { isActive, isLocked } = {}
) => {
  await findSuperAdminOrThrow(id);

  const allUserIds = await getWorkspaceAllUserIds(id);
  const superAdminData = {};
  const teamData = {};

  if (typeof isActive === "boolean") {
    superAdminData.isActive = isActive;
    teamData.isActive = isActive;
  }
  if (typeof isLocked === "boolean") {
    superAdminData.isLocked = isLocked;
    superAdminData.lockedAt = isLocked ? new Date() : null;
    teamData.isLocked = isLocked;
    teamData.lockedAt = isLocked ? new Date() : null;
  }

  const shouldRevoke =
    superAdminData.isActive === false || superAdminData.isLocked === true;
  if (shouldRevoke) {
    superAdminData.tokenVersion = { increment: 1 };
    teamData.tokenVersion = { increment: 1 };
  }

  const updated = await prisma.user.update({
    where: { id },
    data: superAdminData,
  });

  const teamUserIds = allUserIds.filter((uid) => uid !== id);
  if (teamUserIds.length > 0 && Object.keys(teamData).length > 0) {
    await prisma.user.updateMany({
      where: { id: { in: teamUserIds } },
      data: teamData,
    });
  }

  if (shouldRevoke) {
    await Promise.all([
      prisma.userSession.updateMany({
        where: { userId: { in: allUserIds }, revokedAt: null },
        data: { revokedAt: new Date() },
      }),
      prisma.refreshToken.deleteMany({
        where: { userId: { in: allUserIds } },
      }),
      prisma.operator.updateMany({
        where: { userId: id },
        data: { isLoggedIn: false, sessionId: null },
      }),
    ]).catch(() => {});
  }

  return formatSuperAdmin(updated);
};

export const updateSuperAdminPlanService = async (id, payload = {}) => {
  await findSuperAdminOrThrow(id);

  const data = {};
  if (payload.planName !== undefined) {
    data.planName = String(payload.planName || "Free").trim();
  }
  if (payload.planExpiresAt !== undefined) {
    data.planExpiresAt = payload.planExpiresAt
      ? new Date(payload.planExpiresAt)
      : null;
  }
  if (payload.maxUsers !== undefined) {
    data.maxUsers =
      payload.maxUsers === "" || payload.maxUsers === null
        ? null
        : Math.max(0, Number(payload.maxUsers) || 0);
  }
  if (payload.maxWarehouses !== undefined) {
    data.maxWarehouses =
      payload.maxWarehouses === "" || payload.maxWarehouses === null
        ? null
        : Math.max(0, Number(payload.maxWarehouses) || 0);
  }
  if (Array.isArray(payload.allowedPages)) {
    data.allowedPages = payload.allowedPages;
  }

  const updated = await prisma.user.update({
    where: { id },
    data,
  });

  return formatSuperAdmin(updated);
};

export const resetSuperAdminPasswordService = async (id, newPassword) => {
  await findSuperAdminOrThrow(id);
  const pw = String(newPassword || "");
  if (pw.length < 6) {
    throw new AppError("Password must be at least 6 characters.", 400);
  }
  const hashedPassword = await bcrypt.hash(pw, 10);
  await prisma.user.update({
    where: { id },
    data: {
      password: hashedPassword,
      tokenVersion: { increment: 1 },
    },
  });
  await Promise.all([
    prisma.userSession.updateMany({
      where: { userId: id, revokedAt: null },
      data: { revokedAt: new Date() },
    }),
    prisma.refreshToken.deleteMany({ where: { userId: id } }),
  ]).catch(() => {});

  return { success: true };
};

export const forceLogoutSuperAdminService = async (id) => {
  await findSuperAdminOrThrow(id);
  const allUserIds = await getWorkspaceAllUserIds(id);
  await prisma.user.updateMany({
    where: { id: { in: allUserIds } },
    data: { tokenVersion: { increment: 1 } },
  });
  await Promise.all([
    prisma.userSession.updateMany({
      where: { userId: { in: allUserIds }, revokedAt: null },
      data: { revokedAt: new Date() },
    }),
    prisma.refreshToken.deleteMany({ where: { userId: { in: allUserIds } } }),
    prisma.operator.updateMany({
      where: { userId: id },
      data: { isLoggedIn: false, sessionId: null },
    }),
  ]).catch(() => {});

  return { success: true };
};

export const getSuperAdminDetailsService = async (id) => {
  const user = await findSuperAdminOrThrow(id);
  const now = new Date();

  const [
    companies,
    teamMappings,
    operators,
    activeSessions,
    productCount,
    variantCount,
    materialCount,
    warehouseCount,
    rackCount,
    inventoryAgg,
    orderCount,
    amazonOrderCount,
    flipkartOrderCount,
    myntraOrderCount,
    vmsScanCount,
    salesInvoiceCount,
    purchaseInvoiceCount,
    salesOrderCount,
    purchaseOrderCount,
    bankVoucherCount,
    cashVoucherCount,
    journalVoucherCount,
    partyCount,
    marketplaces,
    webstores,
    warehouses,
    recentProducts,
    recentSalesInvoices,
    recentActivityLogs,
  ] = await Promise.all([
    prisma.company.findMany({
      where: { userId: id },
      include: { branches: true },
      orderBy: { createdAt: "desc" },
    }),
    prisma.adminUserMapping.findMany({
      where: { superAdminId: id },
      include: {
        user: {
          select: {
            id: true,
            fullName: true,
            email: true,
            username: true,
            role: true,
            isActive: true,
            isLocked: true,
            department: true,
            company: true,
            createdAt: true,
          },
        },
      },
      orderBy: { createdAt: "desc" },
    }),
    prisma.operator.findMany({
      where: { userId: id },
      select: {
        id: true,
        operatorName: true,
        employeeCode: true,
        isActive: true,
        createdAt: true,
      },
      orderBy: { createdAt: "desc" },
    }),
    prisma.userSession.findMany({
      where: { userId: id, revokedAt: null, expiresAt: { gt: now } },
      select: {
        id: true,
        ipTruncated: true,
        authMethod: true,
        lastActiveAt: true,
        createdAt: true,
      },
      orderBy: { lastActiveAt: "desc" },
    }),
    prisma.product.count({ where: { userId: id } }),
    prisma.productVariant.count({ where: { product: { userId: id } } }),
    prisma.material.count({ where: { userId: id } }),
    prisma.warehouse.count({ where: { userId: id, isActive: true } }),
    prisma.rackStructure.count({ where: { userId: id, isDeleted: false } }),
    prisma.productInventory.aggregate({
      where: { userId: id },
      _sum: { availableStock: true, totalStock: true },
    }),
    prisma.order.count({ where: { userId: id } }),
    prisma.amazonOrder.count({ where: { userId: id } }),
    prisma.flipkartOrder.count({ where: { userId: id } }),
    prisma.myntraOrder.count({ where: { userId: id } }),
    prisma.vMSScan.count({ where: { userId: id } }),
    prisma.salesInvoice.count({ where: { userId: id } }),
    prisma.purchaseInvoice.count({ where: { userId: id } }),
    prisma.salesOrder.count({ where: { userId: id } }),
    prisma.purchaseOrder.count({ where: { userId: id } }),
    prisma.bankVoucher.count({ where: { userId: id, isDeleted: false } }),
    prisma.cashVoucher.count({ where: { userId: id, isDeleted: false } }),
    prisma.journalVoucher.count({ where: { userId: id, isDeleted: false } }),
    prisma.party.count({ where: { userId: id } }),
    prisma.marketplaceConnection.findMany({
      where: { userId: id },
      select: {
        id: true,
        marketplaceAccountId: true,
        status: true,
        environment: true,
        marketplaceRegion: true,
        lastSyncAt: true,
      },
    }),
    prisma.webstore.findMany({
      where: { userId: id },
      select: { id: true, storeName: true, marketplaceName: true },
    }),
    prisma.warehouse.findMany({
      where: { userId: id, isActive: true },
      select: {
        id: true,
        warehouseName: true,
        warehouseCode: true,
        city: true,
        isDefault: true,
      },
    }),
    prisma.product.findMany({
      where: { userId: id },
      orderBy: { createdAt: "desc" },
      take: 15,
      select: {
        id: true,
        productName: true,
        masterSku: true,
        category: true,
        brand: true,
        createdAt: true,
        _count: { select: { variants: true } },
      },
    }),
    prisma.salesInvoice.findMany({
      where: { userId: id },
      orderBy: { createdAt: "desc" },
      take: 15,
      select: {
        id: true,
        invoiceNo: true,
        invoiceDate: true,
        netAmount: true,
        status: true,
        createdAt: true,
      },
    }),
    prisma.userActivityLog.findMany({
      where: { workspaceId: id },
      orderBy: { createdAt: "desc" },
      take: 40,
      select: {
        id: true,
        userName: true,
        userEmail: true,
        userRole: true,
        action: true,
        module: true,
        description: true,
        method: true,
        path: true,
        createdAt: true,
      },
    }),
  ]);

  return {
    profile: formatSuperAdmin(user),
    companies: companies.map((c) => ({
      ...c,
      name: c.companyName,
      gstNo: c.gstNumber,
    })),
    teamUsers: teamMappings.map((m) => m.user),
    operators: operators.map((o) => ({
      ...o,
      name: o.operatorName,
      username: o.employeeCode,
    })),
    activeSessions,
    warehouses: warehouses.map((w) => ({
      ...w,
      name: w.warehouseName,
      code: w.warehouseCode,
    })),
    marketplaces: marketplaces.map((m) => ({
      ...m,
      marketplace: m.marketplaceRegion || m.environment,
    })),
    webstores,
    summary: {
      catalog: {
        productCount,
        variantCount,
        materialCount,
        warehouseCount,
        rackCount,
        availableStock: Number(inventoryAgg._sum?.availableStock || 0),
        totalStock: Number(inventoryAgg._sum?.totalStock || 0),
      },
      orders: {
        orderCount,
        amazonOrderCount,
        flipkartOrderCount,
        myntraOrderCount,
        totalOrders:
          orderCount + amazonOrderCount + flipkartOrderCount + myntraOrderCount,
        vmsScanCount,
      },
      accounting: {
        salesInvoiceCount,
        purchaseInvoiceCount,
        salesOrderCount,
        purchaseOrderCount,
        bankVoucherCount,
        cashVoucherCount,
        journalVoucherCount,
        partyCount,
      },
    },
    recentProducts: recentProducts.map((p) => ({
      id: p.id,
      name: p.productName,
      masterSku: p.masterSku,
      category: p.category,
      brand: p.brand,
      variantsCount: p._count.variants,
      createdAt: p.createdAt,
    })),
    recentSalesInvoices: recentSalesInvoices.map((inv) => ({
      ...inv,
      grandTotal: inv.netAmount,
      paymentStatus: inv.status,
    })),
    recentActivityLogs: recentActivityLogs.map((l) => ({
      ...l,
      actorName: l.userName,
      actorEmail: l.userEmail,
      actorRole: l.userRole,
    })),
  };
};

export const impersonateSuperAdminService = async (
  masterAdminUser,
  targetUserId
) => {
  const target = await prisma.user.findUnique({ where: { id: targetUserId } });
  if (!target || target.role === "MASTER_ADMIN") {
    throw new AppError("Target user not found.", 404);
  }

  if (!target.isActive) {
    throw new AppError("Cannot impersonate an inactive user.", 400);
  }
  if (target.isLocked) {
    throw new AppError("Cannot impersonate a locked user.", 400);
  }

  let workspaceId = target.id;
  if (!SUPERADMIN_ROLES.includes(target.role)) {
    const mapping = await prisma.adminUserMapping.findFirst({
      where: { userId: target.id },
      select: { superAdminId: true },
    });
    if (mapping?.superAdminId) workspaceId = mapping.superAdminId;
  }

  const accessToken = generateAccessToken(
    {
      id: target.id,
      email: target.email,
      role: target.role,
      tokenVersion: target.tokenVersion ?? 1,
      impersonatedBy: masterAdminUser.actualId || masterAdminUser.id,
      isImpersonation: true,
    },
    { expiresIn: "4h" }
  );

  await prisma.userActivityLog
    .create({
      data: {
        workspaceId,
        userId: masterAdminUser.actualId || masterAdminUser.id,
        userName: masterAdminUser.fullName || "NetuOrderOS",
        userEmail: masterAdminUser.email,
        userRole: "MASTER_ADMIN",
        action: "IMPERSONATE",
        module: "MasterAdmin",
        description: `Master Admin logged in as ${target.fullName} (${target.email}, ${target.role}) for support.`,
        method: "POST",
        path: `/api/v1/master-admin/superadmins/${target.id}/impersonate`,
      },
    })
    .catch(() => {});

  const supportInfo = {
    active: true,
    supportName: masterAdminUser.fullName || "NetuOrderOS Support",
    startedAt: new Date().toISOString(),
  };
  activeSupportSessions.set(String(target.id), supportInfo);
  try {
    getIO().to(`user:${target.id}`).emit("support:session_status", supportInfo);
  } catch {}

  return {
    accessToken,
    user: formatSuperAdmin(target),
  };
};

export const sendGlobalAnnouncementService = async (
  masterAdminUser,
  { title, message, priority = "MEDIUM", targetSuperAdminIds = [] } = {}
) => {
  const cleanTitle = String(title || "").trim();
  const cleanMessage = String(message || "").trim();
  if (!cleanTitle || !cleanMessage) {
    throw new AppError("Title and message are required.", 400);
  }

  const upper = String(priority || "MEDIUM").toUpperCase();
  const mappedPriority = upper === "URGENT" ? "CRITICAL" : upper;
  const validPriority = ["LOW", "MEDIUM", "HIGH", "CRITICAL"].includes(
    mappedPriority
  )
    ? mappedPriority
    : "MEDIUM";

  const targets = await prisma.user.findMany({
    where: {
      role: { in: SUPERADMIN_ROLES },
      isActive: true,
      ...(Array.isArray(targetSuperAdminIds) && targetSuperAdminIds.length > 0
        ? { id: { in: targetSuperAdminIds } }
        : {}),
    },
    select: { id: true, email: true, fullName: true },
  });

  if (!targets.length) {
    return { sentCount: 0, emailedCount: 0 };
  }

  await prisma.notification.createMany({
    data: targets.map((t) => ({
      userId: t.id,
      title: cleanTitle,
      message: cleanMessage,
      type: "SYSTEM",
      priority: validPriority,
      entityType: "MASTER_ANNOUNCEMENT",
    })),
  });

  try {
    const io = getIO();
    for (const t of targets) {
      io.to(`user:${t.id}`).emit("notification:new", {
        title: cleanTitle,
        message: cleanMessage,
        priority: validPriority,
        createdAt: new Date().toISOString(),
      });
    }
  } catch {}

  const escapeHtml = (str) =>
    String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");

  const emailResults = await Promise.allSettled(
    targets
      .filter((t) => t.email)
      .map((t) =>
        sendMail({
          to: t.email,
          subject: `[NetuOrderOS ${validPriority}] ${cleanTitle}`,
          html: `
            <div style="font-family: Arial, sans-serif; max-width: 560px; margin: 0 auto; padding: 24px; border: 1px solid #e7e0d2; border-radius: 16px; background: #ffffff;">
              <div style="display: inline-block; background: #FFF9EC; color: #6A4D1D; border: 1px solid #E8C16D; font-size: 11px; font-weight: bold; padding: 4px 10px; border-radius: 999px; margin-bottom: 12px;">
                ${validPriority} ANNOUNCEMENT
              </div>
              <h2 style="margin: 0 0 12px; color: #0A0E1A;">${escapeHtml(cleanTitle)}</h2>
              <p style="color: #334155; font-size: 14px; line-height: 1.6;">
                Hello <strong>${escapeHtml(t.fullName || "SuperAdmin")}</strong>,
              </p>
              <div style="color: #334155; font-size: 14px; line-height: 1.6; white-space: pre-wrap; background: #FAF8F4; padding: 14px; border-radius: 12px; border: 1px solid #F0EAE0;">
                ${escapeHtml(cleanMessage)}
              </div>
              <p style="color: #64748b; font-size: 12px; margin-top: 18px;">
                — NetuOrderOS Platform Team
              </p>
            </div>
          `,
        })
      )
  );

  const emailedCount = emailResults.filter((r) => r.status === "fulfilled").length;

  return { sentCount: targets.length, emailedCount };
};

export const approveSuperAdminService = async (id) => {
  const user = await findSuperAdminOrThrow(id);

  const updated = await prisma.user.update({
    where: { id },
    data: {
      isActive: true,
      isVerified: true,
      isLocked: false,
      lockedAt: null,
    },
  });

  const loginUrl =
    process.env.FRONTEND_URL ||
    process.env.CLIENT_URL ||
    "https://netuorderos.io/login";

  try {
    await sendMail({
      to: user.email,
      subject: "Your NetuOrderOS Account Has Been Approved!",
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 560px; margin: 0 auto; padding: 24px; border: 1px solid #e7e0d2; border-radius: 16px; background: #ffffff;">
          <h2 style="margin: 0 0 12px; color: #0A0E1A;">Welcome to NetuOrderOS!</h2>
          <p style="color: #334155; font-size: 14px; line-height: 1.6;">
            Hello <strong>${user.fullName}</strong>,
          </p>
          <p style="color: #334155; font-size: 14px; line-height: 1.6;">
            Your SuperAdmin account (<strong>${user.email}</strong>) has been <strong>approved</strong> by the NetuOrderOS Master Admin.
          </p>
          <p style="color: #334155; font-size: 14px; line-height: 1.6;">
            You can now sign in and start managing your products, inventory, and orders:
          </p>
          <div style="margin: 24px 0;">
            <a href="${loginUrl}" style="display: inline-block; background: #E8C16D; color: #0A0E1A; font-weight: bold; text-decoration: none; padding: 12px 22px; border-radius: 12px; font-size: 14px;">
              Login to NetuOrderOS
            </a>
          </div>
          <p style="color: #64748b; font-size: 12px;">
            If you have any questions, please contact support.
          </p>
        </div>
      `,
    });
  } catch (mailErr) {
    console.error("[MasterAdmin] Failed to send approval email:", mailErr?.message);
  }

  return formatSuperAdmin(updated);
};

export const rejectSuperAdminService = async (id) => {
  await findSuperAdminOrThrow(id);
  const updated = await prisma.user.update({
    where: { id },
    data: {
      isActive: false,
      isLocked: true,
      lockedAt: new Date(),
      tokenVersion: { increment: 1 },
    },
  });
  return formatSuperAdmin(updated);
};
