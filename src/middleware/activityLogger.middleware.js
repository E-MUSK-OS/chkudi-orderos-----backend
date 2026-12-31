import { basePrisma } from "../config/prisma.js";
import { logUserActivity } from "../services/userHistory.service.js";
import { resolveWorkspaceSuperAdminId } from "../utils/workspace.js";
import {
  activityContextStorage,
  CHILD_OR_JOIN_MODELS,
  pickLabelFromObject,
  sanitizeForLog,
  computeFieldChanges,
} from "../utils/activityContext.js";

const MODULE_LABELS = {
  auth: "Authentication",
  profile: "Profile",
  vms: "Video Management (VMS)",
  media: "Media Gallery",
  operators: "Operator",
  "operator-auth": "Operator Auth",
  accounts: "Accounts & Reports",
  wallet: "Wallet",
  "tag-loops": "Tag Loop",
  notifications: "Notifications",
  warehouses: "Warehouse",
  products: "Product",
  "product-variants": "Product Variant",
  materials: "Material",
  "material-variants": "Material Variant",
  inventories: "Inventory",
  "stock-transfers": "Stock Transfer",
  "sku-mappings": "SKU Mapping",
  "sheet-drafts": "Sheet Draft",
  marketplaces: "Marketplace",
  "marketplace-accounts": "Marketplace Account",
  labels: "Label",
  "asin-imports": "ASIN Imports",
  "myntra-imports": "Myntra Imports",
  "flipkart-imports": "Flipkart Imports",
  "flipkart-orders": "Flipkart Order",
  "amazon-orders": "Amazon Order",
  "amazon-analytics": "Amazon Analytics",
  amazon: "Amazon Integration",
  parties: "Party",
  "ledger-book": "Ledger Book",
  "sales-challans": "Sales Challan",
  "sales-orders": "Sales Order",
  "sales-invoices": "Sales Invoice",
  "sales-credit-notes": "Sales Credit Note",
  "purchase-challans": "Purchase Challan",
  "purchase-orders": "Purchase Order",
  "purchase-invoices": "Purchase Invoice",
  "purchase-debit-notes": "Purchase Debit Note",
  "material-purchase-orders": "Material Purchase Order",
  "material-purchase-challans": "Material Purchase Challan",
  "material-purchase-invoices": "Material Purchase Invoice",
  "material-purchase-debit-notes": "Material Purchase Debit Note",
  "material-order-desk": "Material Order Desk",
  "material-issue-notes": "Material Issue Note",
  "material-return-notes": "Material Return Note",
  "quality-checks": "Quality Check",
  "material-opening-stocks": "Material Opening Stock",
  "product-opening-stocks": "Product Opening Stock",
  "stock-assessments": "Stock Assessment",
  "remnant-management": "Remnant Management",
  webstores: "Webstore",
  "manage-users": "Manage Users",
  "user-management": "Manage Users",
  companies: "Company & Branch",
  employees: "Employee",
  "salaried-employees": "Salaried Employee",
  "client-configuration": "Client Configuration",
  "requested-pos": "Requested PO",
  "setting-masters": "Setting Masters",
  contact: "Contact",
  "bank-vouchers": "Bank Voucher",
  "journal-vouchers": "Journal Voucher",
  "cash-vouchers": "Cash Voucher",
  reports: "Report",
  "courier-partners": "Courier Partner",
  "tax-class": "Tax Class",
  "rack-structures": "Rack Structure",
  dictionary: "Dictionary",
  "marketplace-policies": "Marketplace Policy",
  "seller-discounts": "Seller Discount",
  "marketplace-product-categories": "Marketplace - Product Category",
  "upload-mappings": "Upload Mapping",
  "courier-expenses": "Courier Expense",
  "production-targets": "Production Target",
  "stock-transfer-orders": "Stock Transfer Order",
};

// Tables managed via $queryRawUnsafe / $executeRawUnsafe instead of Prisma ORM models
const RAW_SQL_ROUTES = [
  {
    pattern: /^\/production-targets(?:\/([^/]+))?(?:\/|$)/i,
    table: "ProductionTarget",
    module: "Production Target",
    idGroup: 1,
  },
  {
    pattern: /^\/stock-transfer-orders(?:\/([^/]+))?(?:\/|$)/i,
    table: "StockTransferOrder",
    module: "Stock Transfer Order",
    idGroup: 1,
  },
  {
    pattern: /^\/marketplace-policies(?:\/([^/]+))?(?:\/|$)/i,
    table: "MarketplacePolicy",
    module: "Marketplace Policy",
    idGroup: 1,
  },
  {
    pattern: /^\/seller-discounts(?:\/([^/]+))?(?:\/|$)/i,
    table: "SellerDiscount",
    module: "Seller Discount",
    idGroup: 1,
  },
  {
    pattern: /^\/marketplace-product-categories(?:\/([^/]+))?(?:\/|$)/i,
    table: "MarketplaceProductCategory",
    module: "Marketplace - Product Category",
    idGroup: 1,
  },
  {
    pattern: /^\/upload-mappings(?:\/([^/]+))?(?:\/|$)/i,
    table: "UploadMapping",
    module: "Upload Mapping",
    idGroup: 1,
  },
  {
    pattern: /^\/courier-expenses(?:\/([^/]+))?(?:\/|$)/i,
    table: "CourierExpense",
    module: "Courier Expense",
    idGroup: 1,
  },
  {
    pattern: /^\/dictionary(?:\/([^/]+))?(?:\/|$)/i,
    table: "DictionaryEntry",
    module: "Dictionary",
    idGroup: 1,
  },
  {
    pattern: /^\/companies\/branches\/([^/]+)(?:\/|$)/i,
    table: "CompanyBranch",
    module: "Company & Branch",
    idGroup: 1,
  },
  {
    pattern: /^\/companies\/[^/]+\/branches\/([^/]+)(?:\/|$)/i,
    table: "CompanyBranch",
    module: "Company & Branch",
    idGroup: 1,
  },
  {
    pattern: /^\/companies(?:\/[^/]+)?\/branches(?:\/|$)/i,
    table: "CompanyBranch",
    module: "Company & Branch",
    idGroup: null,
  },
  {
    pattern: /^\/reports\/account\/remuneration-salary(?:\/([^/]+))?(?:\/|$)/i,
    table: "RemunerationSalaryReport",
    module: "Remuneration & Salary Report",
    idGroup: 1,
  },
  {
    pattern: /^\/flipkart-imports(?:\/([^/]+))?(?:\/|$)/i,
    table: "FlipkartImports",
    module: "Flipkart Imports",
    idGroup: 1,
  },
];

const SKIP_EXACT_OR_PREFIX_PATHS = [
  // These endpoints exchange customer details and raw invoice documents.
  "/myntra-orders",
  "/storefront/v4",
  "/failureinventory",
  // OAuth codes, state and browser verifiers must stay out of generic request logs.
  "/amazon/connect/start",
  "/amazon/connect/complete",
  "/health",
  "/user-history",
  "/operator-auth/heartbeat",
  "/operator-auth/me",
  // Handled directly by auth.controller.js or noisy session checks
  "/auth/login",
  "/auth/verify-login-otp",
  "/auth/resend-login-otp",
  "/auth/logout",
  "/auth/refresh-token",
  "/auth/me",
];

const EXPORT_PATH_RE =
  /\/(export|download|sample|template|tally-export|bulk-export|pdf|csv|xlsx|excel|print)(\/|$)/i;
const IMPORT_PATH_RE =
  /\/(import|import-excel|bulk-import|upload-csv|upload-excel|sync-import)(\/|$)/i;
const STATUS_PATH_RE =
  /\/(status|toggle|approve|reject|cancel|complete|activate|deactivate|read|read-all|dismiss)(\/|$)/i;
const UPDATE_POST_PATH_RE =
  /\/(update|edit|status|toggle|adjust|approve|reject|cancel|complete|reset|upsert)(\/|$)/i;
const NON_ID_TAIL_RE =
  /^(list|all|summary|stats|count|search|dropdown|options|groups|seed-defaults|config|me|health|heartbeat|export|download|import|bulk|draft|next-no|next-number|sku|check)$/i;

export function normalizeIpAddress(req) {
  const xff = req.headers?.["x-forwarded-for"];
  let ip = "";
  if (typeof xff === "string" && xff.trim()) {
    ip = xff.split(",")[0].trim();
  } else if (Array.isArray(xff) && xff.length > 0) {
    ip = String(xff[0]).trim();
  } else {
    ip = req.headers?.["x-real-ip"] || req.ip || req.socket?.remoteAddress || "";
  }
  ip = String(ip).trim();
  if (ip.startsWith("::ffff:")) ip = ip.slice(7);
  if (ip === "::1") ip = "127.0.0.1";
  return ip || null;
}

export function parseDeviceSummary(userAgent) {
  if (!userAgent || typeof userAgent !== "string") return "Unknown";
  const ua = userAgent;

  let browser = "Browser";
  if (/Edg\//i.test(ua)) browser = "Edge";
  else if (/OPR\//i.test(ua) || /Opera/i.test(ua)) browser = "Opera";
  else if (/Chrome\//i.test(ua) && !/Chromium/i.test(ua)) browser = "Chrome";
  else if (/Firefox\//i.test(ua)) browser = "Firefox";
  else if (/Safari\//i.test(ua) && !/Chrome/i.test(ua)) browser = "Safari";
  else if (/PostmanRuntime|Insomnia|curl|node/i.test(ua)) browser = "API Client";

  let os = "";
  if (/Windows NT/i.test(ua)) os = "Windows";
  else if (/Mac OS X|Macintosh/i.test(ua)) os = "macOS";
  else if (/Android/i.test(ua)) os = "Android";
  else if (/iPhone|iPad|iPod/i.test(ua)) os = "iOS";
  else if (/Linux/i.test(ua)) os = "Linux";

  return os ? `${browser} on ${os}` : browser;
}

function getRelativeApiPath(req) {
  const raw = req.originalUrl || req.url || "/";
  const withoutQuery = raw.split("?")[0] || "/";
  return withoutQuery.replace(/^\/api\/v1(?=\/|$)/i, "") || "/";
}

function formatModelDisplayName(modelName) {
  if (!modelName) return "System";
  const normalized = String(modelName).replace(/^Flipcart/, "Flipkart");
  return normalized.replace(/([a-z0-9])([A-Z])/g, "$1 $2").trim();
}

function formatSegmentDisplayName(segment) {
  if (!segment) return "System";
  return String(segment)
    .replace(/[-_]+/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase())
    .trim();
}

function resolveModuleName(cleanPath, primaryModel) {
  const segments = cleanPath.split("/").filter(Boolean);
  const first = segments[0]?.toLowerCase() || "";

  if (cleanPath.startsWith("/reports/account/remuneration-salary")) {
    return "Remuneration & Salary Report";
  }
  if (first === "companies" && segments.some((s) => s.toLowerCase() === "branches")) {
    return "Company & Branch";
  }
  if (first && MODULE_LABELS[first]) {
    return MODULE_LABELS[first];
  }
  if (primaryModel) {
    return formatModelDisplayName(primaryModel);
  }
  if (first) {
    return formatSegmentDisplayName(first);
  }
  return "System";
}

function matchRawSqlRoute(cleanPath) {
  for (const cfg of RAW_SQL_ROUTES) {
    const match = cleanPath.match(cfg.pattern);
    if (match) {
      const entityId = cfg.idGroup ? match[cfg.idGroup] || null : null;
      const validId =
        entityId && !NON_ID_TAIL_RE.test(entityId) ? decodeURIComponent(entityId) : null;
      return { cfg, entityId: validId };
    }
  }
  return null;
}

async function fetchRawRecordById(tableName, id) {
  if (!tableName || !id) return null;
  try {
    const safeTable = String(tableName).replace(/[^A-Za-z0-9_]/g, "");
    const rows = await basePrisma.$queryRawUnsafe(
      `SELECT * FROM "${safeTable}" WHERE "id" = $1 LIMIT 1`,
      String(id)
    );
    return Array.isArray(rows) && rows.length > 0 ? rows[0] : null;
  } catch {
    return null;
  }
}

function parseContentDispositionFilename(res) {
  const cd = res.getHeader?.("content-disposition");
  if (!cd || typeof cd !== "string") return null;

  const utf8Match = cd.match(/filename\*\s*=\s*(?:UTF-8''|utf-8'')([^;]+)/i);
  if (utf8Match?.[1]) {
    try {
      return decodeURIComponent(utf8Match[1].replace(/^["']|["']$/g, "").trim());
    } catch {
      return utf8Match[1].replace(/^["']|["']$/g, "").trim();
    }
  }

  const plainMatch = cd.match(/filename\s*=\s*"?([^";]+)"?/i);
  if (plainMatch?.[1]) {
    return plainMatch[1].trim();
  }
  return null;
}

function isDownloadResponse(cleanPath, req, res) {
  const cd = String(res.getHeader?.("content-disposition") || "");
  if (/attachment/i.test(cd)) return true;

  const ct = String(res.getHeader?.("content-type") || "").toLowerCase();
  if (
    ct.includes("application/pdf") ||
    ct.includes("text/csv") ||
    ct.includes("spreadsheetml") ||
    ct.includes("ms-excel") ||
    ct.includes("application/zip") ||
    ct.includes("application/octet-stream")
  ) {
    return true;
  }

  if (EXPORT_PATH_RE.test(cleanPath) || /\.(csv|xlsx|xls|pdf|zip)(\?|$)/i.test(cleanPath)) {
    return true;
  }

  if (
    req.method === "GET" &&
    typeof req.query?.format === "string" &&
    /^(csv|xlsx|xls|pdf|zpl)$/i.test(req.query.format)
  ) {
    return true;
  }

  return false;
}

function isSingleRecordDetailGet(cleanPath, resData) {
  if (!resData || typeof resData !== "object" || Array.isArray(resData)) return false;
  if (Array.isArray(resData.items) || Array.isArray(resData.rows) || Array.isArray(resData.logs)) {
    // Paginated collection wrapper rather than a single entity view (unless it has its own id + no pagination)
    if (resData.total !== undefined || resData.totalPages !== undefined || resData.pagination) {
      return false;
    }
  }

  const segments = cleanPath.split("/").filter(Boolean);
  if (segments.length < 2) return false;
  if (cleanPath.startsWith("/client-configuration")) return false;

  const last = segments[segments.length - 1];
  if (NON_ID_TAIL_RE.test(last)) return false;

  // Accept either explicit UUID/CUID/numeric IDs or single detail responses carrying an `id` field
  return Boolean(resData.id || segments.length === 2);
}

function resolveActorContext(req, resData) {
  // 1. Standard JWT user (SUPERADMIN, ADMIN, USER)
  if (req.user) {
    const workspaceId =
      req.workspaceId ||
      req.user.workspaceId ||
      req.user.superAdminId ||
      resolveWorkspaceSuperAdminId(req.user) ||
      req.user.id;
    const userId = req.actualUserId || req.user.actualId || req.user.id;
    if (!workspaceId || !userId) return null;

    return {
      workspaceId: String(workspaceId),
      userId: String(userId),
      userName: req.user.fullName || req.user.username || req.user.email || "User",
      userEmail: req.user.email || null,
      userRole: req.user.role || "USER",
    };
  }

  // 2. Operator JWT (verifyOperatorJWT)
  if (req.operator) {
    const op = req.operator;
    const ownerUser = op.user;
    const workspaceId =
      ownerUser?.workspaceId ||
      ownerUser?.superAdminId ||
      (ownerUser ? resolveWorkspaceSuperAdminId(ownerUser) : null) ||
      ownerUser?.id ||
      op.userId;
    if (!workspaceId) return null;

    return {
      workspaceId: String(workspaceId),
      userId: String(op.id || op.userId),
      userName: op.operatorName
        ? op.employeeCode
          ? `${op.operatorName} (${op.employeeCode})`
          : op.operatorName
        : op.employeeCode || "Operator",
      userEmail: ownerUser?.email || null,
      userRole: "OPERATOR",
    };
  }

  // 3. Fallback from response payload if any
  const userObj = resData?.user;
  if (userObj?.id) {
    const workspaceId = resolveWorkspaceSuperAdminId(userObj) || userObj.id;
    return {
      workspaceId: String(workspaceId),
      userId: String(userObj.id),
      userName: userObj.fullName || userObj.username || "User",
      userEmail: userObj.email || null,
      userRole: userObj.role || "USER",
    };
  }

  return null;
}

function isTrackableRequest(req, cleanPath) {
  if (req.method === "OPTIONS" || req.method === "HEAD") return false;

  for (const prefix of SKIP_EXACT_OR_PREFIX_PATHS) {
    if (cleanPath === prefix || cleanPath.startsWith(`${prefix}/`)) {
      return false;
    }
  }

  // Background config/notification/profile GET fetches happen on every page load; mutations on these routes are still tracked
  if (
    req.method === "GET" &&
    (cleanPath.startsWith("/client-configuration") ||
      cleanPath === "/notifications" ||
      cleanPath.startsWith("/notifications/") ||
      cleanPath === "/profile" ||
      cleanPath.startsWith("/profile/"))
  ) {
    return false;
  }

  return true;
}

function selectPrimaryEvent(events, method, cleanPath) {
  if (!Array.isArray(events) || events.length === 0) return null;

  const nonChild = events.filter((e) => !CHILD_OR_JOIN_MODELS.has(e.model));
  const pool = nonChild.length > 0 ? nonChild : events;

  if (method === "DELETE") {
    const deletes = pool.filter((e) => e.operation === "DELETE");
    if (deletes.length > 0) return deletes[deletes.length - 1];
    return pool[pool.length - 1];
  }

  if (method === "PUT" || method === "PATCH") {
    const updatesWithChanges = pool.filter(
      (e) => e.operation === "UPDATE" && Array.isArray(e.changes) && e.changes.length > 0
    );
    if (updatesWithChanges.length > 0) return updatesWithChanges[0];
    const updates = pool.filter((e) => e.operation === "UPDATE");
    if (updates.length > 0) return updates[0];
    return pool[0];
  }

  // POST: could be CREATE, or POST-based upsert / update / status / delete
  if (!UPDATE_POST_PATH_RE.test(cleanPath)) {
    const creates = pool.filter((e) => e.operation === "CREATE");
    if (creates.length > 0) return creates[0];
  }

  const updatesWithChanges = pool.filter(
    (e) => e.operation === "UPDATE" && Array.isArray(e.changes) && e.changes.length > 0
  );
  if (updatesWithChanges.length > 0) return updatesWithChanges[0];

  return pool[0];
}

function mergeEventChanges(events, primaryEvent, reqBody, resData) {
  const combined = [];
  const seen = new Set();

  const pushChange = (ch) => {
    if (!ch || !ch.field) return;
    const sig = `${ch.field}::${ch.before}::${ch.after}`;
    if (seen.has(sig)) return;
    seen.add(sig);
    combined.push(ch);
  };

  if (primaryEvent?.changes) {
    for (const ch of primaryEvent.changes) {
      pushChange(ch);
      if (combined.length >= 20) break;
    }
  }

  for (const ev of events) {
    if (combined.length >= 20) break;
    if (ev === primaryEvent || !Array.isArray(ev.changes) || ev.changes.length === 0) continue;

    const prefix =
      ev.label && ev.label !== primaryEvent?.label
        ? `${ev.label} • `
        : CHILD_OR_JOIN_MODELS.has(ev.model)
          ? `${formatModelDisplayName(ev.model)} • `
          : "";

    for (const ch of ev.changes) {
      pushChange({
        ...ch,
        field: `${ev.model}.${ch.field}`,
        label: prefix ? `${prefix}${ch.label}` : ch.label,
      });
      if (combined.length >= 20) break;
    }
  }

  // Fallback: if update touched DB fields not present directly on args.data diff (or controller transformed DTO), compare beforeRecord against req.body & resData
  if (
    combined.length === 0 &&
    primaryEvent?.operation === "UPDATE" &&
    primaryEvent.beforeRecord
  ) {
    const fallbackChanges = computeFieldChanges(primaryEvent.beforeRecord, reqBody, resData);
    for (const ch of fallbackChanges) {
      pushChange(ch);
      if (combined.length >= 20) break;
    }
  }

  return combined;
}

function extractBulkSamples(events, reqBody, resData) {
  const samples = [];
  const addSample = (val) => {
    if (!val || typeof val !== "string") return;
    const clean = val.trim();
    if (clean && !samples.includes(clean) && samples.length < 10) {
      samples.push(clean);
    }
  };

  for (const ev of events || []) {
    if (ev.label) addSample(ev.label);
  }

  if (Array.isArray(resData)) {
    for (const item of resData.slice(0, 10)) {
      addSample(pickLabelFromObject(item));
    }
  } else if (Array.isArray(reqBody?.items)) {
    for (const item of reqBody.items.slice(0, 10)) {
      addSample(pickLabelFromObject(item));
    }
  }

  const maxCount = Math.max(
    ...(events || []).map((e) => Number(e.count || 0)),
    Array.isArray(resData) ? resData.length : 0,
    Array.isArray(reqBody?.items) ? reqBody.items.length : 0,
    samples.length
  );

  if (maxCount > 1 && samples.length > 0) {
    return { count: maxCount, samples };
  }
  return null;
}

function buildUpdateDescription(entityLabel, moduleName, changes) {
  const target = entityLabel || moduleName;
  if (Array.isArray(changes) && changes.length > 0) {
    const first = changes[0];
    const diffSnippet = `${first.label}: ${first.before} → ${first.after}`;
    const extra = changes.length > 1 ? ` (+${changes.length - 1} more)` : "";
    return `Updated ${target} — ${diffSnippet}${extra}`;
  }
  return `Updated ${target}${entityLabel && moduleName ? ` (${moduleName})` : ""}`;
}

export const activityLoggerMiddleware = (req, res, next) => {
  const cleanPath = getRelativeApiPath(req);
  if (!isTrackableRequest(req, cleanPath)) {
    return next();
  }

  const ctx = {
    req,
    cleanPath,
    events: [],
    resData: null,
    errorMessage: null,
    rawBeforeRecord: null,
    rawMatch: matchRawSqlRoute(cleanPath),
  };

  // Tee res.json without changing controller behavior or payload
  const originalJson = res.json.bind(res);
  res.json = (body) => {
    if (body && typeof body === "object") {
      if (body.data !== undefined) {
        ctx.resData = body.data;
      } else {
        ctx.resData = body;
      }
      if (body.message && res.statusCode >= 400) {
        ctx.errorMessage = String(body.message);
      }
    }
    return originalJson(body);
  };

  let logged = false;
  res.on("finish", () => {
    if (logged) return;
    logged = true;

    setImmediate(async () => {
      try {
        const ipAddress = normalizeIpAddress(req);
        const userAgent = req.headers?.["user-agent"] || null;
        const device = parseDeviceSummary(userAgent);
        const statusCode = res.statusCode || 200;
        const isSuccess = statusCode >= 200 && statusCode < 400;

        const actor = resolveActorContext(req, ctx.resData);
        if (!actor?.workspaceId) return;

        // 1. Operator Auth Login / Logout
        if (cleanPath.startsWith("/operator-auth/")) {
          if (cleanPath === "/operator-auth/login" && req.method === "POST") {
            const op = ctx.resData?.operator || ctx.resData;
            const opCode = op?.employeeCode || req.body?.employeeCode || "";
            const opName = op?.operatorName || "";
            const displayOp = opName && opCode ? `${opName} (${opCode})` : opCode || opName || "Operator";

            if (isSuccess) {
              await logUserActivity({
                workspaceId: actor.workspaceId,
                userId: String(op?.id || actor.userId),
                userName: displayOp,
                userEmail: actor.userEmail,
                userRole: "OPERATOR",
                action: "LOGIN",
                module: "Operator Auth",
                entityId: op?.id ? String(op.id) : null,
                entityNo: opCode || opName || null,
                method: req.method,
                path: cleanPath,
                description: `Operator login successful — ${displayOp}`,
                details: {
                  status: "SUCCESS",
                  statusCode,
                  device,
                  employeeCode: opCode || null,
                  operatorName: opName || null,
                },
                ipAddress,
                userAgent,
              });
            } else {
              await logUserActivity({
                workspaceId: actor.workspaceId,
                userId: actor.userId,
                userName: actor.userName,
                userEmail: actor.userEmail,
                userRole: actor.userRole,
                action: "LOGIN",
                module: "Operator Auth",
                entityNo: opCode || null,
                method: req.method,
                path: cleanPath,
                description: `Operator login failed${opCode ? ` (${opCode})` : ""}${ctx.errorMessage ? `: ${ctx.errorMessage}` : ""}`,
                details: {
                  status: "FAILED",
                  statusCode,
                  errorMessage: ctx.errorMessage,
                  device,
                },
                ipAddress,
                userAgent,
              });
            }
            return;
          }

          if (cleanPath === "/operator-auth/logout" && req.method === "POST") {
            const op = req.operator || {};
            const opCode = op.employeeCode || "";
            const opName = op.operatorName || "";
            const displayOp = opName && opCode ? `${opName} (${opCode})` : opCode || opName || actor.userName;

            await logUserActivity({
              workspaceId: actor.workspaceId,
              userId: String(op.id || actor.userId),
              userName: displayOp,
              userEmail: actor.userEmail,
              userRole: "OPERATOR",
              action: "LOGOUT",
              module: "Operator Auth",
              entityId: op.id ? String(op.id) : null,
              entityNo: opCode || opName || null,
              method: req.method,
              path: cleanPath,
              description: `Operator logout successful — ${displayOp}`,
              details: {
                status: isSuccess ? "SUCCESS" : "FAILED",
                statusCode,
                device,
                employeeCode: opCode || null,
                operatorName: opName || null,
              },
              ipAddress,
              userAgent,
            });
            return;
          }
          return;
        }

        const isMutationVerb = ["POST", "PUT", "PATCH", "DELETE"].includes(req.method);
        const primaryEvent = selectPrimaryEvent(ctx.events, req.method, cleanPath);
        const moduleName = resolveModuleName(cleanPath, primaryEvent?.model || ctx.rawMatch?.cfg?.module);

        // 2. Failed Mutation Requests
        if (!isSuccess) {
          if (!isMutationVerb) return;
          const failAction =
            req.method === "DELETE" ? "DELETE" : req.method === "POST" ? "CREATE" : "UPDATE";
          const targetLabel =
            pickLabelFromObject(req.body) || pickLabelFromObject(ctx.rawBeforeRecord) || req.params?.id || null;

          await logUserActivity({
            ...actor,
            action: failAction,
            module: moduleName,
            entityId: req.params?.id || ctx.rawMatch?.entityId || null,
            entityNo: targetLabel,
            method: req.method,
            path: cleanPath,
            description: `Failed ${failAction.toLowerCase()} on ${targetLabel ? `${targetLabel} (${moduleName})` : moduleName}${ctx.errorMessage ? ` — ${ctx.errorMessage}` : ""}`,
            details: {
              status: "FAILED",
              statusCode,
              errorMessage: ctx.errorMessage || `HTTP ${statusCode}`,
              device,
            },
            ipAddress,
            userAgent,
          });
          return;
        }

        // 3. File Export / Download (GET or POST without DB mutations, or attachment responses)
        if (
          isDownloadResponse(cleanPath, req, res) &&
          (req.method === "GET" || ctx.events.length === 0)
        ) {
          const fileName =
            parseContentDispositionFilename(res) ||
            (req.query?.fileName ? String(req.query.fileName) : null) ||
            (req.body?.fileName ? String(req.body.fileName) : null);

          const targetLabel =
            fileName ||
            pickLabelFromObject(ctx.resData) ||
            pickLabelFromObject(req.query) ||
            pickLabelFromObject(req.body) ||
            req.params?.id ||
            null;

          const filters = sanitizeForLog(
            {
              ...(req.query || {}),
              ...(req.body && typeof req.body === "object" && !Array.isArray(req.body)
                ? req.body
                : {}),
            },
            12
          );

          await logUserActivity({
            ...actor,
            action: "EXPORT",
            module: moduleName,
            entityId: req.params?.id || null,
            entityNo: targetLabel,
            method: req.method,
            path: cleanPath,
            description: fileName
              ? `Downloaded ${fileName} (${moduleName})`
              : `Exported ${targetLabel ? `${targetLabel} (${moduleName})` : moduleName}`,
            details: {
              status: "SUCCESS",
              statusCode,
              exportedFile: fileName || targetLabel || moduleName,
              ...(filters ? { filters } : {}),
              device,
            },
            ipAddress,
            userAgent,
          });
          return;
        }

        // 4. Bulk / Excel / CSV File Import
        if (req.method === "POST" && IMPORT_PATH_RE.test(cleanPath)) {
          const uploadedFile =
            req.file?.originalname ||
            (Array.isArray(req.files) ? req.files[0]?.originalname : null) ||
            req.body?.fileName ||
            null;
          const bulkSummary = extractBulkSamples(ctx.events, req.body, ctx.resData);
          const count =
            bulkSummary?.count ||
            ctx.resData?.importedCount ||
            ctx.resData?.count ||
            ctx.resData?.createdCount ||
            null;
          const entityNo = uploadedFile || bulkSummary?.samples?.[0] || null;

          await logUserActivity({
            ...actor,
            action: "IMPORT",
            module: moduleName,
            entityNo,
            method: req.method,
            path: cleanPath,
            description: `Imported ${uploadedFile || moduleName}${count ? ` (${count} record(s))` : ""}`,
            details: {
              status: "SUCCESS",
              statusCode,
              ...(uploadedFile ? { importedFile: uploadedFile } : {}),
              ...(bulkSummary ? { bulkSummary } : {}),
              device,
            },
            ipAddress,
            userAgent,
          });
          return;
        }

        // 5. Prisma ORM Tracked Mutations (Dynamic across ALL Prisma models!)
        if (primaryEvent) {
          const allChanges = mergeEventChanges(ctx.events, primaryEvent, req.body, ctx.resData);
          const bulkSummary = extractBulkSamples(ctx.events, req.body, ctx.resData);
          const entityId =
            primaryEvent.entityId ||
            ctx.resData?.id ||
            req.params?.id ||
            null;
          const entityNo =
            primaryEvent.label ||
            pickLabelFromObject(ctx.resData) ||
            pickLabelFromObject(primaryEvent.beforeRecord) ||
            pickLabelFromObject(req.body) ||
            null;

          let action = primaryEvent.operation;
          if (action === "UPDATE") {
            const isPureStatus =
              STATUS_PATH_RE.test(cleanPath) ||
              (allChanges.length > 0 &&
                allChanges.every(
                  (c) =>
                    c.field === "status" ||
                    c.field === "isActive" ||
                    String(c.field).endsWith(".status") ||
                    String(c.field).endsWith(".isActive")
                ));
            if (isPureStatus) {
              action = "STATUS_CHANGE";
            }
          }

          let description = "";
          const details = {
            status: "SUCCESS",
            statusCode,
            device,
            model: formatModelDisplayName(primaryEvent.model),
          };

          if (action === "CREATE") {
            description = entityNo
              ? `Created ${entityNo} (${moduleName})`
              : `Created ${moduleName}`;
            const createdValues =
              sanitizeForLog(primaryEvent.afterRecord) ||
              sanitizeForLog(ctx.resData) ||
              sanitizeForLog(req.body);
            if (createdValues) details.createdValues = createdValues;
          } else if (action === "DELETE") {
            description = entityNo
              ? `Deleted ${entityNo} (${moduleName})`
              : `Deleted ${moduleName}`;
            const deletedSnapshot =
              (primaryEvent.beforeRecord && typeof primaryEvent.beforeRecord === "object"
                ? primaryEvent.beforeRecord
                : null) || sanitizeForLog(ctx.resData);
            if (deletedSnapshot) details.deletedSnapshot = deletedSnapshot;
          } else if (action === "STATUS_CHANGE") {
            const stChange = allChanges[0];
            description = stChange
              ? `Updated status for ${entityNo || moduleName} — ${stChange.before} → ${stChange.after}`
              : `Updated status for ${entityNo || moduleName}`;
            if (allChanges.length > 0) details.changes = allChanges;
          } else {
            description = buildUpdateDescription(entityNo, moduleName, allChanges);
            if (allChanges.length > 0) details.changes = allChanges;
          }

          if (bulkSummary) {
            details.bulkSummary = bulkSummary;
          }

          await logUserActivity({
            ...actor,
            action,
            module: moduleName,
            entityId: entityId ? String(entityId) : null,
            entityNo: entityNo ? String(entityNo) : null,
            method: req.method,
            path: cleanPath,
            description,
            details,
            ipAddress,
            userAgent,
          });
          return;
        }

        // 6. Raw SQL / Non-ORM Fallback Mutations (ProductionTarget, StockTransferOrder, MarketplacePolicy, SellerDiscount, Dictionary, CompanyBranch, RemunerationSalaryReport, FlipkartImports, JSON configs)
        if (isMutationVerb) {
          const beforeRaw = ctx.rawBeforeRecord;
          const isDelete = req.method === "DELETE";
          const isUpdate =
            req.method === "PUT" ||
            req.method === "PATCH" ||
            Boolean(beforeRaw) ||
            UPDATE_POST_PATH_RE.test(cleanPath);

          let action = isDelete ? "DELETE" : isUpdate ? "UPDATE" : "CREATE";
          const changes =
            action === "UPDATE"
              ? computeFieldChanges(beforeRaw, req.body, ctx.resData)
              : [];

          if (
            action === "UPDATE" &&
            (STATUS_PATH_RE.test(cleanPath) ||
              (changes.length > 0 &&
                changes.every((c) => c.field === "status" || c.field === "isActive")))
          ) {
            action = "STATUS_CHANGE";
          }

          const entityId =
            ctx.resData?.id ||
            beforeRaw?.id ||
            ctx.rawMatch?.entityId ||
            req.params?.id ||
            null;

          const entityNo =
            pickLabelFromObject(beforeRaw) ||
            pickLabelFromObject(ctx.resData) ||
            pickLabelFromObject(req.body) ||
            (entityId ? String(entityId) : null);

          let description = "";
          const details = {
            status: "SUCCESS",
            statusCode,
            device,
          };

          if (action === "CREATE") {
            description = entityNo
              ? `Created ${entityNo} (${moduleName})`
              : `Created ${moduleName}`;
            const createdValues =
              sanitizeForLog(ctx.resData) || sanitizeForLog(req.body);
            if (createdValues) details.createdValues = createdValues;
          } else if (action === "DELETE") {
            description = entityNo
              ? `Deleted ${entityNo} (${moduleName})`
              : `Deleted ${moduleName}`;
            const deletedSnapshot =
              sanitizeForLog(beforeRaw) || sanitizeForLog(ctx.resData);
            if (deletedSnapshot) details.deletedSnapshot = deletedSnapshot;
          } else if (action === "STATUS_CHANGE") {
            const stChange = changes[0];
            description = stChange
              ? `Updated status for ${entityNo || moduleName} — ${stChange.before} → ${stChange.after}`
              : `Updated status for ${entityNo || moduleName}`;
            if (changes.length > 0) details.changes = changes;
          } else {
            description = buildUpdateDescription(entityNo, moduleName, changes);
            if (changes.length > 0) details.changes = changes;
          }

          await logUserActivity({
            ...actor,
            action,
            module: moduleName,
            entityId: entityId ? String(entityId) : null,
            entityNo: entityNo ? String(entityNo) : null,
            method: req.method,
            path: cleanPath,
            description,
            details,
            ipAddress,
            userAgent,
          });
          return;
        }

        // 7. View Logging via GET (Single-Record Detail & List/Page Views)
        if (req.method === "GET") {
          const isDetail = isSingleRecordDetailGet(cleanPath, ctx.resData);
          const entityNo = isDetail ? pickLabelFromObject(ctx.resData) : null;
          const queryFilters = sanitizeForLog(req.query);

          await logUserActivity({
            ...actor,
            action: "VIEW",
            module: moduleName,
            entityId: isDetail && ctx.resData?.id ? String(ctx.resData.id) : null,
            entityNo: entityNo ? String(entityNo) : null,
            method: req.method,
            path: cleanPath,
            description: entityNo
              ? `Viewed ${entityNo} (${moduleName})`
              : `Viewed ${moduleName} (${cleanPath})`,
            details: {
              status: "SUCCESS",
              statusCode,
              ...(queryFilters ? { filters: queryFilters } : {}),
              device,
            },
            ipAddress,
            userAgent,
          });
        }
      } catch (err) {
        // Never allow logging errors to crash the server
        console.error("[activityLogger] async log error:", err?.message || err);
      }
    });
  });

  // For the small set of raw SQL tables, snapshot before PUT/PATCH/DELETE before controller runs
  const needsRawPreRead =
    ctx.rawMatch &&
    ctx.rawMatch.entityId &&
    ["PUT", "PATCH", "DELETE"].includes(req.method);

  if (needsRawPreRead) {
    fetchRawRecordById(ctx.rawMatch.cfg.table, ctx.rawMatch.entityId)
      .then((row) => {
        ctx.rawBeforeRecord = row;
      })
      .catch(() => { })
      .finally(() => {
        activityContextStorage.run(ctx, () => next());
      });
    return;
  }

  return activityContextStorage.run(ctx, () => next());
};
