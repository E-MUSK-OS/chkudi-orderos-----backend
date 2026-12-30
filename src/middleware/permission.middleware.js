/**
 * Permission Middleware for checking Granular CRUD Rights (Create, Read, Update, Delete)
 */

const PERMISSION_ID_TO_PAGE_SLUG = {
  dashboard: "dashboard",
  vms: "vms",
  "vms/scans": "vms/scans",
  "vms/scans/vms": "vms/scans/vms",
  "vms/scans/trackingid-scan": "vms/scans/trackingid-scan",
  "vms/operator": "vms/operator",
  "vms/operator/vms": "vms/operator/vms",
  "vms/admin": "vms/admin",
  "vms/admin/users": "vms/admin/users",
  "vms/admin/account": "vms/admin/account",
  "products/inventory": "products/inventory",
  "inventory/product": "products/inventory",
  "inventory/product/product-inventory": "products/inventory",
  "settings/update-inventory": "products/inventory",
  "/dashboard/settings/update-inventory": "products/inventory",
  "update-inventory": "products/inventory",
  "settings/manage-product": "settings/manage-product",
  "settings/manage-product/product-profile": "settings/manage-product",
  "settings/manage-product/upload-mapping": "settings/manage-product",
  "settings/manage-product/master-product-profile": "settings/manage-product",
  "settings/manage-product/rack-structure": "settings/manage-product/rack-structure",
  "settings/manage-material": "settings/manage-material",
  "settings/manage-material/material-profile": "settings/manage-material",
  "settings/manage-material/master-material-profile": "settings/manage-material",
  "order-process": "order-process",
  "order-process/myntra/manage-tag-loop": "order-process/myntra/manage-tag-loop",
  "order-process/myntra/myntra-order": "order-process/myntra/myntra-order",
  "order-process/myntra/myntra-picklist": "order-process/myntra/myntra-picklist",
  "order-process/myntra/stock-analysis": "order-process/myntra/stock-analysis",
  "order-process/myntra/invoice-formatter": "order-process/myntra/invoice-formatter",
  "order-process/amazon/dashboard": "order-process/amazon/dashboard",
  "order-process/amazon/order-process": "order-process/amazon/order-process",
  "order-process/amazon/awb-scan": "order-process/amazon/awb-scan",
  "order-process/amazon/missing-orders": "order-process/amazon/missing-orders",
  "order-process/amazon/thankyou-message": "order-process/amazon/thankyou-message",
  "order-process/flipkart/order-process": "order-process/flipkart/order-process",
  "order-process/flipkart/awb-scan": "order-process/flipkart/awb-scan",
  "products-analytics/amazon": "products-analytics/amazon",
  "transaction/sales/po-based": "transaction/sales/po-based",
  "transaction/sales/po-based/upload-requested-po": "transaction/sales/po-based",
  "sales/product-gallery": "sales/product-gallery",
  "sales/sales-challan": "sales/sales-challan",
  "sales/sales-invoice": "sales/sales-invoice",
  "purchase/finish-goods/challan": "purchase/finish-goods/challan",
  "purchase/finish-goods/invoice": "purchase/finish-goods/invoice",
  "account/vouchers/bank-vouchers": "account/vouchers/bank-vouchers",
  "account/vouchers/cash-vouchers": "account/vouchers/cash-vouchers",
  "account/vouchers/journal-vouchers": "account/vouchers/journal-vouchers",
  "account/vouchers/courier-expense": "account/vouchers/courier-expense",
  "settings/webstore": "settings/webstore",
  "settings/labels/label-config": "settings/labels/label-config",
  "settings/labels/label-print": "settings/labels/label-print",
  "settings/manage-users": "settings/manage-users",
  "/dashboard/settings/manage-users/user-profile": "settings/manage-users",
  "/dashboard/settings/manage-users/user-profile/create-user": "settings/manage-users",
  "settings/manage-users/user-profile": "settings/manage-users",
  "settings/manage-users/user-profile/create-user": "settings/manage-users",
  "manage-users": "settings/manage-users",
  profile: "profile",
  warehouse: "warehouse",
  wallet: "wallet",
  notification: "notification",
  "account/profile": "profile",
  "account/warehouse": "warehouse",
  "account/wallet": "wallet",
  "account/notification": "notification",
  // Aliases
  vms_tracking: "vms/scans/trackingid-scan",
  products_profile: "settings/manage-product",
  order_process_amazon: "order-process/amazon/order-process",
  order_process_flipkart: "order-process/flipkart/order-process",
  order_process_myntra: "order-process/myntra/myntra-picklist",
  warehouse_inventory: "products/inventory",
  settings_update_inventory: "settings/update-inventory",
  sku_mapping: "settings/labels/label-print",
  barcode_labels: "settings/labels/label-config",
  settings_manage_users: "settings/manage-users",
  order_purchase_mat: "purchase/finish-goods/challan",
  challan_purchase_mat: "purchase/finish-goods/challan",
  invoice_purchase_mat: "purchase/finish-goods/invoice",
  debit_note_mat: "sales/sales-invoice",
  order_desk_purchase_mat: "purchase/finish-goods/challan",
};

/**
 * Checks if a user has permission for a specific action on a resource.
 * @param {string} resourceId - The permission id or page slug (e.g. "settings/manage-product")
 * @param {"create" | "read" | "update" | "delete"} action - The CRUD action
 */
export const requirePermission = (resourceId, action) => {
  return (req, res, next) => {
    try {
      const user = req.user;

      if (!user) {
        return res.status(401).json({
          success: false,
          message: "Authentication required",
        });
      }

      // 1. Super Admin has full unrestricted access to everything
      if (user.role === "SUPERADMIN") {
        return next();
      }

      // 2. Check granular rights JSON FIRST if present
      if (user.rights) {
        try {
          const rightsList = typeof user.rights === "string" ? JSON.parse(user.rights) : user.rights;
          if (Array.isArray(rightsList) && rightsList.length > 0) {
            const cleanQuery = (PERMISSION_ID_TO_PAGE_SLUG[resourceId] || resourceId)
              .replace(/^\/dashboard\/?/, "")
              .replace(/\/+$/, "")
              .toLowerCase();

            const getCandidates = (p) => {
              if (!p || !p.id) return [];
              const cleanId = p.id.replace(/^\/dashboard\/?/, "").replace(/\/+$/, "").toLowerCase();
              const cleanPath = (p.path || "").replace(/^\/dashboard\/?/, "").replace(/\/+$/, "").toLowerCase();
              const mapped =
                PERMISSION_ID_TO_PAGE_SLUG[p.id] ||
                PERMISSION_ID_TO_PAGE_SLUG[cleanId] ||
                PERMISSION_ID_TO_PAGE_SLUG[cleanPath] ||
                "";
              const raw = [
                cleanId,
                cleanPath,
                mapped.replace(/^\/dashboard\/?/, "").replace(/\/+$/, "").toLowerCase(),
              ];
              return Array.from(new Set(raw.filter(Boolean)));
            };

            // 1. Exact match first
            let matchingPerms = rightsList.filter((p) =>
              getCandidates(p).includes(cleanQuery)
            );

            // 2. Longest ancestor match (e.g. parent permission for a sub-resource)
            if (matchingPerms.length === 0) {
              let bestLen = 0;
              let bestAncestors = [];
              for (const p of rightsList) {
                for (const candidate of getCandidates(p)) {
                  if (cleanQuery.startsWith(`${candidate}/`)) {
                    if (candidate.length > bestLen) {
                      bestLen = candidate.length;
                      bestAncestors = [p];
                    } else if (candidate.length === bestLen) {
                      bestAncestors.push(p);
                    }
                  }
                }
              }
              matchingPerms = bestAncestors;
            }

            // 3. Descendant match (e.g. module root checked when only child pages are in rights)
            if (matchingPerms.length === 0) {
              matchingPerms = rightsList.filter((p) =>
                getCandidates(p).some((candidate) => candidate.startsWith(`${cleanQuery}/`))
              );
            }

            if (matchingPerms.length > 0) {
              const isAllowed = matchingPerms.some((p) => Boolean(p[action]));
              if (isAllowed) {
                return next();
              }
              return res.status(403).json({
                success: false,
                message: `Access denied. You do not have '${action}' permission for this resource.`,
              });
            }
          }
        } catch (e) {
          console.error("Error parsing user rights in middleware:", e);
        }
      }

      const allowedPages = user.allowedPages || [];

      // 3. Fallback: "ALL" page access grants full permissions if no specific rights entry exists
      if (allowedPages.includes("ALL")) {
        return next();
      }

      // 3b. For ADMIN with unconfigured / empty allowedPages (legacy default), grant access
      if (user.role === "ADMIN" && allowedPages.length === 0 && (!user.rights || user.rights === "[]")) {
        return next();
      }

      // 4. Fallback for legacy users without specific `rights` JSON
      // If the resource page is in allowedPages, allow read, or allow write only when no granular rights JSON is set
      const hasPageAccess = allowedPages.some(
        (page) => page === resourceId || resourceId.startsWith(`${page}/`) || page.startsWith(`${resourceId}/`)
      );

      const hasExplicitRights =
        Array.isArray(user.rights)
          ? user.rights.length > 0
          : typeof user.rights === "string" && user.rights.trim() !== "" && user.rights.trim() !== "[]";

      if (hasPageAccess && (action === "read" || !hasExplicitRights)) {
        return next();
      }

      return res.status(403).json({
        success: false,
        message: `Access denied. You do not have permission to access ${resourceId}.`,
      });
    } catch (err) {
      console.error("Permission check error:", err);
      return res.status(500).json({
        success: false,
        message: "Internal server error during authorization check",
      });
    }
  };
};

// Maps mounted /api/v1/<prefix> routes (that don't already have explicit requirePermission)
// to their canonical Manage Users permission IDs.
const ROUTE_PREFIX_TO_PERMISSION = [
  // VMS & Operators
  ["/api/v1/vms", "vms/scans"],
  ["/api/v1/operators", "vms/admin/users"],
  ["/api/v1/accounts", "vms/admin/account"],
  // Myntra
  ["/api/v1/tag-loops", "order-process/myntra/manage-tag-loop"],
  ["/api/v1/myntra-orders", "order-process/myntra/myntra-order"],
  ["/api/v1/myntra-imports", "order-process/myntra/stock-analysis"],
  // Amazon / Flipkart / Analytics / Labels / Warehouse / Wallet
  ["/api/v1/amazon-analytics", "products-analytics/amazon"],
  ["/api/v1/asin-imports", "order-process/amazon/order-process"],
  ["/api/v1/flipkart-imports", "order-process/flipkart/order-process"],
  ["/api/v1/sheet-drafts", "order-process/amazon/order-process"],
  ["/api/v1/warehouses", "warehouse"],
  ["/api/v1/wallet", "wallet"],
  ["/api/v1/labels", "settings/labels/label-config"],
  ["/api/v1/sku-mappings", "settings/labels/label-print"],
  // Products & Materials
  ["/api/v1/product-variants", "settings/manage-product"],
  ["/api/v1/materials", "settings/manage-material/material-profile"],
  ["/api/v1/material-variants", "settings/manage-material/material-profile"],
  ["/api/v1/material-opening-stocks", "inventory/material/stock-management/set-opening-stock/material"],
  ["/api/v1/product-opening-stocks", "inventory/material/stock-management/set-opening-stock/product"],
  ["/api/v1/quality-checks", "inventory/material/quality-check/pending"],
  ["/api/v1/stock-assessments", "inventory/material/stock-management/stock-assessment"],
  ["/api/v1/remnant-management", "inventory/material/remnant-management/inward"],
  ["/api/v1/stock-transfers", "inventory/material/material-inventory"],
  ["/api/v1/transfers", "inventory/material/material-inventory"],
  // Sales & Purchase
  ["/api/v1/requested-pos", "transaction/sales/po-based/upload-requested-po"],
  ["/api/v1/sales-orders", "offline-sales/sales-order"],
  ["/api/v1/sales-challans", "sales/sales-challan"],
  ["/api/v1/sales-invoices", "sales/sales-invoice"],
  ["/api/v1/sales-credit-notes", "offline-sales/credit-note"],
  ["/api/v1/purchase-orders", "purchase/finish-goods/order"],
  ["/api/v1/purchase-indents", "purchase/indent"],
  ["/api/v1/purchase-indrafts", "purchase/finish-goods/indraft"],
  ["/api/v1/purchase-challans", "purchase/finish-goods/challan"],
  ["/api/v1/purchase-invoices", "purchase/finish-goods/invoice"],
  ["/api/v1/purchase-debit-notes", "purchase/finish-goods/debit-note"],
  ["/api/v1/material-purchase-orders", "purchase/material/order"],
  ["/api/v1/material-purchase-challans", "purchase/material/challan"],
  ["/api/v1/material-purchase-invoices", "purchase/material/invoice"],
  ["/api/v1/material-purchase-debit-notes", "purchase/material/debit-note/return"],
  ["/api/v1/material-order-desk", "purchase/material/order-desk"],
  ["/api/v1/material-issue-notes", "inventory/material/min"],
  ["/api/v1/material-return-notes", "inventory/material/mrn"],
  // Production
  ["/api/v1/production-targets", "production/production-target"],
  ["/api/v1/stock-transfer-orders", "production/stock-transfer-order"],
  ["/api/v1/material-issue-orders", "production/material-issue-order"],
  ["/api/v1/cutting-orders", "production/in-house/cutting/order"],
  ["/api/v1/cutting-layer-returns", "production/in-house/cutting/layer-return"],
  ["/api/v1/cutting-returns", "production/in-house/cutting/return"],
  ["/api/v1/cutting-status", "production/in-house/cutting/status"],
  ["/api/v1/pre-stitching-issues", "production/in-house/pre-stitching/issue"],
  ["/api/v1/pre-stitching-returns", "production/in-house/pre-stitching/return"],
  ["/api/v1/pre-stitching-invoices", "production/in-house/pre-stitching/invoice"],
  ["/api/v1/pre-stitching-discount-debit-notes", "production/in-house/pre-stitching/discount-debit-note"],
  ["/api/v1/pre-stitching-status", "production/in-house/pre-stitching/status"],
  ["/api/v1/stitching-issues", "production/in-house/stitching/issue"],
  ["/api/v1/sub-stitching-issue-returns", "production/in-house/stitching/sub-stitching/issue-return"],
  ["/api/v1/sub-stitching-ready-to-returns", "production/in-house/stitching/sub-stitching/ready-to-return"],
  ["/api/v1/sub-stitching-status", "production/in-house/stitching/sub-stitching/status"],
  ["/api/v1/stitching-returns", "production/in-house/stitching/return"],
  ["/api/v1/stitching-invoices", "production/in-house/stitching/invoice"],
  ["/api/v1/stitching-discount-debit-notes", "production/in-house/stitching/discount-debit-note"],
  ["/api/v1/stitching-return-desks", "production/in-house/stitching/return-desk"],
  ["/api/v1/stitching-status", "production/in-house/stitching/status"],
  ["/api/v1/stitching-worker-remunerations", "production/in-house/stitching/worker-remuneration"],
  ["/api/v1/pre-finishing-issues", "production/in-house/pre-finishing/issue"],
  ["/api/v1/pre-finishing-returns", "production/in-house/pre-finishing/return"],
  ["/api/v1/pre-finishing-invoices", "production/in-house/pre-finishing/invoice"],
  ["/api/v1/pre-finishing-discount-debit-notes", "production/in-house/pre-finishing/discount-debit-note"],
  ["/api/v1/pre-finishing-status", "production/in-house/pre-finishing/status"],
  ["/api/v1/finishing-bundle-issues", "production/in-house/finishing/issue/bundle-wise"],
  ["/api/v1/finishing-pcs-issues", "production/in-house/finishing/issue/pcs-wise"],
  ["/api/v1/finishing-returns", "production/in-house/finishing/return"],
  ["/api/v1/finishing-invoices", "production/in-house/finishing/invoice"],
  ["/api/v1/finishing-discount-debit-notes", "production/in-house/finishing/discount-debit-note"],
  ["/api/v1/finishing-return-desk", "production/in-house/finishing/return-desk"],
  ["/api/v1/finishing-status", "production/in-house/finishing/status"],
  ["/api/v1/set-making", "production/in-house/finishing/set-making"],
  ["/api/v1/ready-to-dispatch", "production/in-house/ready-to-dispatch"],
  ["/api/v1/quick-transfer", "production/in-house/quick-transfer"],
  ["/api/v1/in-house-job-work-orders", "production/in-house/job-work/order"],
  ["/api/v1/in-house-job-work-layer-returns", "production/in-house/job-work/layer-return"],
  ["/api/v1/in-house-job-work-returns", "production/in-house/job-work/return"],
  ["/api/v1/repairing-issues", "production/repairing/issue"],
  ["/api/v1/repairing-returns", "production/repairing/return"],
  ["/api/v1/repairing-remunerations", "production/repairing/remuneration"],
  ["/api/v1/repairing-penalties", "production/repairing/penalty"],
  ["/api/v1/mill-process-orders", "production/out-side/mill-process/order"],
  ["/api/v1/mill-process-returns", "production/out-side/mill-process/return"],
  ["/api/v1/mill-process-invoices", "production/out-side/mill-process/invoice"],
  ["/api/v1/mill-process-debit-notes", "production/out-side/mill-process/debit-note"],
  ["/api/v1/mill-process-report", "production/out-side/mill-process/report"],
  ["/api/v1/pre-job-work-orders", "production/out-side/pre-job-work/order"],
  ["/api/v1/pre-job-work-returns", "production/out-side/pre-job-work/return"],
  ["/api/v1/pre-job-work-invoices", "production/out-side/pre-job-work/invoice"],
  ["/api/v1/pre-job-work-debit-notes", "production/out-side/pre-job-work/debit-note"],
  ["/api/v1/pre-job-work-report", "production/out-side/pre-job-work/report"],
  ["/api/v1/out-side-job-work-orders", "production/out-side/job-work/order"],
  ["/api/v1/out-side-job-work-challans", "production/out-side/job-work/challan"],
  ["/api/v1/out-side-job-work-invoices", "production/out-side/job-work/invoice"],
  ["/api/v1/out-side-job-work-discount-debit-notes", "production/out-side/job-work/discount-debit-note"],
  ["/api/v1/out-side-job-work-report", "production/out-side/job-work/report"],
  // Company, Parties, Settings, Reports
  ["/api/v1/companies", "setting/company-profile"],
  ["/api/v1/parties", "setting/manage-company/ledger-book"],
  ["/api/v1/ledger-book", "setting/manage-company/ledger-book"],
  ["/api/v1/employees", "setting/manage-company/employee-profile"],
  ["/api/v1/salaried-employees", "setting/manage-company/salaried-employee"],
  ["/api/v1/webstores", "settings/webstore"],
  ["/api/v1/marketplace-policies", "settings/marketplace-policy/marketplace"],
  ["/api/v1/seller-discounts", "settings/marketplace-policy/seller-discount"],
  ["/api/v1/marketplace-product-categories", "settings/marketplace-policy/product-category"],
  ["/api/v1/upload-mappings", "settings/manage-product"],
  ["/api/v1/courier-expenses", "account/vouchers/courier-expense"],
  ["/api/v1/dictionary", "settings/dictionary"],
  ["/api/v1/setting-masters", "settings/setting-masters"],
  ["/api/v1/reports", "report/sales/product-sales-rate"],
  ["/api/v1/production-lot-status", "report/production/lot-status"],
  ["/api/v1/production-cost-report", "report/production/cost-report"],
];

function inferCrudActionFromRequest(req) {
  const method = (req.method || "GET").toUpperCase();
  if (method === "GET" || method === "HEAD") return "read";
  if (method === "DELETE") return "delete";
  if (method === "PUT" || method === "PATCH") return "update";

  // POST: distinguish read-only queries and update/process actions from creates
  const fullPath = ((req.baseUrl || "") + (req.path || "")).toLowerCase();
  if (
    /\/(user|search|list|stats|summary|count|check|filter|export|download|preview|fetch-documents|fetch-by-id|fetch-by-packet|returnrecon|fetch_status|report|reports)(\/|$)/i.test(
      fullPath
    )
  ) {
    return "read";
  }
  if (
    /\/(process-picking|process|update|sync|toggle|status|adjust|accept|reject|cancel|update_status)(\/|$)/i.test(
      fullPath
    )
  ) {
    return "update";
  }
  return "create";
}

export const enforceMountedRoutePermission = (req, res, next) => {
  if (
    !req.user ||
    req.user.role === "SUPERADMIN" ||
    req.user.role === "MASTER_ADMIN" ||
    req.operator
  ) {
    return next();
  }

  const fullPath = ((req.baseUrl || "") + (req.path || "")).split("?")[0].toLowerCase();
  const matched = ROUTE_PREFIX_TO_PERMISSION.find(
    ([prefix]) => fullPath === prefix || fullPath.startsWith(`${prefix}/`)
  );

  if (!matched) {
    return next();
  }

  const action = inferCrudActionFromRequest(req);
  return requirePermission(matched[1], action)(req, res, next);
};

/**
 * Checks if a user has at least one of the specified permissions.
 * @param {Array<[string, "create" | "read" | "update" | "delete"]>} permissionRules
 */
export const requireAnyPermission = (permissionRules) => {
  return (req, res, next) => {
    try {
      const user = req.user;
      if (!user) {
        return res.status(401).json({
          success: false,
          message: "Authentication required",
        });
      }

      if (user.role === "SUPERADMIN") {
        return next();
      }

      for (const [resourceId, action] of permissionRules) {
        let passed = false;
        const fakeNext = () => {
          passed = true;
        };
        const fakeRes = {
          status: () => ({ json: () => { } }),
        };
        requirePermission(resourceId, action)(req, fakeRes, fakeNext);
        if (passed) {
          return next();
        }
      }

      return res.status(403).json({
        success: false,
        message: "Access denied. Insufficient permissions.",
      });
    } catch (err) {
      console.error("Permission check error in requireAnyPermission:", err);
      return res.status(500).json({
        success: false,
        message: "Internal server error during authorization check",
      });
    }
  };
};

