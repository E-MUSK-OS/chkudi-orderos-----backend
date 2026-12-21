import { basePrisma as prisma } from "../config/prisma.js";

const recentViewCache = new Map();
const VIEW_DEDUP_WINDOW_MS = 20 * 1000;

function cleanupViewCache() {
  if (recentViewCache.size > 2000) {
    const now = Date.now();
    for (const [k, ts] of recentViewCache.entries()) {
      if (now - ts > VIEW_DEDUP_WINDOW_MS) {
        recentViewCache.delete(k);
      }
    }
  }
}

export const getIstDate = (date = new Date()) => {
  const istOffsetMs = (5 * 60 + 30) * 60 * 1000;
  return new Date(date.getTime() + istOffsetMs);
};

export const calculateSeventhDay6Pm = (createdAt = new Date()) => {
  const ist = getIstDate(createdAt);
  const year = ist.getUTCFullYear();
  const month = ist.getUTCMonth();
  const day = ist.getUTCDate() + 7;
  return new Date(Date.UTC(year, month, day, 18, 0, 0, 0));
};

export function getTodayIstDateString() {
  return getIstDate(new Date()).toISOString().slice(0, 10);
}

export function buildDateRangeFilter({ dates, startDate, endDate }) {
  const dateList = Array.isArray(dates)
    ? dates
    : typeof dates === "string" && dates.trim()
      ? dates
          .split(",")
          .map((d) => d.trim())
          .filter(Boolean)
      : [];

  if (dateList.length > 0) {
    const orRanges = [];
    for (const dStr of dateList) {
      const start = new Date(`${dStr}T00:00:00.000Z`);
      const end = new Date(`${dStr}T23:59:59.999Z`);
      if (!Number.isNaN(start.getTime()) && !Number.isNaN(end.getTime())) {
        orRanges.push({ createdAt: { gte: start, lte: end } });
      }
    }
    if (orRanges.length > 0) {
      return { OR: orRanges };
    }
  }

  const todayIst = getTodayIstDateString();
  const sStr = startDate || todayIst;
  const eStr = endDate || sStr;
  const sDate = new Date(`${sStr}T00:00:00.000Z`);
  const eDate = new Date(`${eStr}T23:59:59.999Z`);

  if (!Number.isNaN(sDate.getTime()) && !Number.isNaN(eDate.getTime())) {
    return { createdAt: { gte: sDate, lte: eDate } };
  }

  return {
    createdAt: {
      gte: new Date(`${todayIst}T00:00:00.000Z`),
      lte: new Date(`${todayIst}T23:59:59.999Z`),
    },
  };
}

export async function deleteExpiredUserHistoryService({ dryRun = false } = {}) {
  const istNow = getIstDate(new Date());
  if (dryRun) {
    const count = await prisma.userActivityLog.count({
      where: { expiresAt: { lte: istNow } },
    });
    return { count, dryRun: true };
  }
  return prisma.userActivityLog.deleteMany({
    where: {
      expiresAt: { lte: istNow },
    },
  });
}

export async function logUserActivity({
  workspaceId,
  userId,
  userName,
  userEmail = null,
  userRole = "USER",
  action,
  module,
  entityId = null,
  entityNo = null,
  method = null,
  path = null,
  description,
  details = null,
  ipAddress = null,
  userAgent = null,
}) {
  try {
    if (!workspaceId || !userId || !action || !module || !description) return null;

    cleanupViewCache();
    const dedupEntity = entityId || entityNo;
    const dedupTarget = dedupEntity
      ? `${path || ""}:${dedupEntity}`
      : path || description;
    const key =
      action === "EXPORT" || action === "PRINT"
        ? `${userId}:${action}`
        : `${userId}:${action}:${module}:${dedupTarget}`;
    const prev = recentViewCache.get(key);
    const now = Date.now();
    const windowMs = action === "VIEW" ? VIEW_DEDUP_WINDOW_MS : action === "EXPORT" || action === "PRINT" ? 3000 : 2000;
    if (prev && now - prev < windowMs) {
      return null;
    }
    recentViewCache.set(key, now);

    const currentMoment = new Date();
    const istNow = getIstDate(currentMoment);
    const expiresAt = calculateSeventhDay6Pm(currentMoment);

    return await prisma.userActivityLog.create({
      data: {
        workspaceId: String(workspaceId),
        userId: String(userId),
        userName: String(userName || "Unknown User"),
        userEmail: userEmail ? String(userEmail) : null,
        userRole: String(userRole || "USER"),
        action: String(action).toUpperCase(),
        module: String(module),
        entityId: entityId ? String(entityId) : null,
        entityNo: entityNo ? String(entityNo) : null,
        method: method ? String(method).toUpperCase() : null,
        path: path ? String(path).slice(0, 500) : null,
        description: String(description).slice(0, 1000),
        details: details ?? undefined,
        ipAddress: ipAddress ? String(ipAddress).slice(0, 120) : null,
        userAgent: userAgent ? String(userAgent).slice(0, 400) : null,
        createdAt: istNow,
        expiresAt,
      },
    });
  } catch (err) {
    console.error("UserActivityLog write failed:", err?.message || err);
    return null;
  }
}

export async function getWorkspaceUsersWithHistorySummaryService({
  workspaceId,
  dates,
  startDate,
  endDate,
}) {
  const dateFilter = buildDateRangeFilter({ dates, startDate, endDate });

  const [users, activityGroups] = await Promise.all([
    prisma.user.findMany({
      where: {
        OR: [
          { id: workspaceId },
          { ownerId: workspaceId },
          { createdById: workspaceId },
          { userMapping: { superAdminId: workspaceId } },
        ],
      },
      select: {
        id: true,
        fullName: true,
        username: true,
        email: true,
        role: true,
        department: true,
        avatar: true,
        isActive: true,
      },
    }),
    prisma.userActivityLog.groupBy({
      by: ["userId"],
      where: {
        workspaceId,
        ...dateFilter,
      },
      _count: { id: true },
      _max: { createdAt: true },
    }),
  ]);

  const countMap = new Map();
  for (const row of activityGroups) {
    countMap.set(row.userId, {
      count: row._count.id,
      lastActivityAt: row._max.createdAt,
    });
  }

  const rolePriority = { SUPERADMIN: 0, ADMIN: 1, USER: 2 };

  const enriched = users
    .map((u) => {
      const stats = countMap.get(u.id);
      return {
        ...u,
        activityCount: stats?.count || 0,
        lastActivityAt: stats?.lastActivityAt || null,
      };
    })
    .sort((a, b) => {
      const ra = rolePriority[a.role] ?? 9;
      const rb = rolePriority[b.role] ?? 9;
      if (ra !== rb) return ra - rb;
      if (b.activityCount !== a.activityCount) return b.activityCount - a.activityCount;
      return (a.fullName || "").localeCompare(b.fullName || "");
    });

  return enriched;
}

export async function getUserHistoryLogsService({
  workspaceId,
  userId,
  dates,
  startDate,
  endDate,
  action,
  module,
  search,
  page = 1,
  pageSize = 10,
}) {
  const dateFilter = buildDateRangeFilter({ dates, startDate, endDate });
  const andConditions = [{ workspaceId }, dateFilter];

  if (userId && userId !== "ALL") {
    andConditions.push({ userId });
  }

  if (action && action !== "ALL") {
    andConditions.push({ action: action.toUpperCase() });
  }

  if (module && module !== "ALL") {
    andConditions.push({ module });
  }

  if (search && search.trim()) {
    const q = search.trim();
    const qLower = q.toLowerCase();

    const orSearch = [
      { userName: { contains: q, mode: "insensitive" } },
      { userEmail: { contains: q, mode: "insensitive" } },
      { userRole: { contains: q, mode: "insensitive" } },
      { action: { contains: q, mode: "insensitive" } },
      { module: { contains: q, mode: "insensitive" } },
      { entityNo: { contains: q, mode: "insensitive" } },
      { entityId: { contains: q, mode: "insensitive" } },
      { description: { contains: q, mode: "insensitive" } },
      { path: { contains: q, mode: "insensitive" } },
      { ipAddress: { contains: q, mode: "insensitive" } },
      { method: { contains: q, mode: "insensitive" } },
      { userAgent: { contains: q, mode: "insensitive" } },
    ];

    // Match human-readable action labels (e.g. "Viewed" -> "VIEW", "Created" -> "CREATE")
    const actionAliases = {
      CREATE: ["create", "created", "add", "added"],
      VIEW: ["view", "viewed", "read", "opened"],
      UPDATE: ["update", "updated", "edit", "edited"],
      DELETE: ["delete", "deleted", "remove", "removed"],
      STATUS_CHANGE: ["status", "status change", "changed status"],
      EXPORT: ["export", "exported", "download", "downloaded"],
      IMPORT: ["import", "imported", "upload", "uploaded"],
      PRINT: ["print", "printed"],
      LOGIN: ["login", "logged in", "signed in"],
      LOGOUT: ["logout", "logged out", "signed out"],
    };
    const matchedActions = Object.entries(actionAliases)
      .filter(([, terms]) => terms.some((t) => t.includes(qLower) || qLower.includes(t)))
      .map(([code]) => code);
    if (matchedActions.length > 0) {
      orSearch.push({ action: { in: matchedActions } });
    }

    // Match normalized localhost IP queries against "::1" or "127.0.0.1"
    if ("127.0.0.1 (localhost)".includes(qLower) || "localhost".includes(qLower)) {
      orSearch.push({
        ipAddress: { in: ["::1", "::ffff:127.0.0.1", "127.0.0.1", "127.0.0.1 (Localhost)"] },
      });
    }

    // Match formatted Date & Time strings (createdAt is already stored as literal IST)
    try {
      const dateMatchRows = await prisma.$queryRaw`
        SELECT "id"
        FROM "UserActivityLog"
        WHERE "workspaceId" = ${workspaceId}
          AND (
            to_char("createdAt", 'DD-MM-YYYY DD Mon YYYY HH12:MI:SS AM HH24:MI:SS') ILIKE ${`%${q}%`}
            OR to_char("createdAt", 'YYYY-MM-DD HH24:MI:SS') ILIKE ${`%${q}%`}
          )
        LIMIT 500
      `;
      if (Array.isArray(dateMatchRows) && dateMatchRows.length > 0) {
        orSearch.push({ id: { in: dateMatchRows.map((r) => r.id) } });
      }
    } catch {
      // Non-fatal fallback if date search query fails
    }

    andConditions.push({ OR: orSearch });
  }

  const where = { AND: andConditions };
  const safePage = Math.max(1, Number(page) || 1);
  const safeLimit = Math.min(100, Math.max(1, Number(pageSize) || 10));
  const skip = (safePage - 1) * safeLimit;

  // Base where without action filter for summary pills
  const summaryWhere = {
    AND: andConditions.filter((c) => !Object.prototype.hasOwnProperty.call(c, "action")),
  };

  const [logs, total, actionGroups, moduleGroups] = await Promise.all([
    prisma.userActivityLog.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip,
      take: safeLimit,
    }),
    prisma.userActivityLog.count({ where }),
    prisma.userActivityLog.groupBy({
      by: ["action"],
      where: summaryWhere,
      _count: { id: true },
    }),
    prisma.userActivityLog.groupBy({
      by: ["module"],
      where: summaryWhere,
      _count: { id: true },
    }),
  ]);

  const summary = {
    total: 0,
    CREATE: 0,
    VIEW: 0,
    UPDATE: 0,
    DELETE: 0,
    LOGIN: 0,
    OTHER: 0,
  };

  for (const grp of actionGroups) {
    const cnt = grp._count.id;
    summary.total += cnt;
    if (Object.prototype.hasOwnProperty.call(summary, grp.action)) {
      summary[grp.action] += cnt;
    } else {
      summary.OTHER += cnt;
    }
  }

  const modules = moduleGroups
    .map((m) => m.module)
    .filter(Boolean)
    .sort((a, b) => a.localeCompare(b));

  return {
    logs,
    pagination: {
      total,
      page: safePage,
      pageSize: safeLimit,
      totalPages: Math.max(1, Math.ceil(total / safeLimit)),
    },
    summary,
    modules,
  };
}
