/**
 * Permission Middleware for checking Granular CRUD Rights (Create, Read, Update, Delete)
 */

const PERMISSION_ID_TO_PAGE_SLUG = {
  dashboard: "dashboard",
  vms: "vms",
  "vms/scans": "vms/scans",
  "vms/scans/trackingid-scan": "vms/scans/trackingid-scan",
  "vms/operator": "vms/operator",
  "vms/admin": "vms/admin",
  "vms/admin/users": "vms/admin/users",
  "vms/admin/account": "vms/admin/account",
  "products/inventory": "products/inventory",
  "settings/update-inventory": "products/inventory",
  "/dashboard/settings/update-inventory": "products/inventory",
  "settings/manage-product": "settings/manage-product",
  "order-process": "order-process",
  "order-process/myntra/manage-tag-loop": "order-process/myntra/manage-tag-loop",
  "order-process/myntra/myntra-order": "order-process/myntra/myntra-order",
  "order-process/myntra/myntra-picklist": "order-process/myntra/myntra-picklist",
  "order-process/myntra/stock-analysis": "order-process/myntra/stock-analysis",
  "order-process/myntra/invoice-formatter": "order-process/myntra/invoice-formatter",
  "order-process/amazon/order-process": "order-process/amazon/order-process",
  "order-process/amazon/awb-scan": "order-process/amazon/awb-scan",
  "order-process/flipkart/order-process": "order-process/flipkart/order-process",
  "order-process/flipkart/awb-scan": "order-process/flipkart/awb-scan",
  "order-process/flipkart/order-process": "order-process/flipkart/order-process",
  "order-process/flipkart/awb-scan": "order-process/flipkart/awb-scan",
  "products-analytics/amazon": "products-analytics/amazon",
  "transaction/sales/po-based": "transaction/sales/po-based",
  "sales/product-gallery": "sales/product-gallery",
  "sales/sales-challan": "sales/sales-challan",
  "sales/sales-invoice": "sales/sales-invoice",
  "purchase/finish-goods/challan": "purchase/finish-goods/challan",
  "purchase/finish-goods/invoice": "purchase/finish-goods/invoice",
  "account/vouchers/bank-vouchers": "account/vouchers/bank-vouchers",
  "account/vouchers/cash-vouchers": "account/vouchers/cash-vouchers",
  "account/vouchers/journal-vouchers": "account/vouchers/journal-vouchers",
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
  order_process_flipkart: "order-process/flipkart/order-process",
  order_process_myntra: "order-process/myntra/myntra-picklist",
  warehouse_inventory: "products/inventory",
  settings_update_inventory: "products/inventory",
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
            const cleanQuery = resourceId.replace(/^\/dashboard\/?/, "").replace(/\/+$/, "").toLowerCase();

            // Find all matching permission entries (exact, slug-mapped, or sub-route with '/' boundary)
            const matchingPerms = rightsList.filter((p) => {
              if (!p || !p.id) return false;
              const cleanId = p.id.replace(/^\/dashboard\/?/, "").replace(/\/+$/, "").toLowerCase();
              const cleanPath = (p.path || "").replace(/^\/dashboard\/?/, "").replace(/\/+$/, "").toLowerCase();
              const mapped = (PERMISSION_ID_TO_PAGE_SLUG[p.id] || "").toLowerCase();
              return (
                cleanId === cleanQuery ||
                cleanPath === cleanQuery ||
                mapped === cleanQuery ||
                cleanId.startsWith(`${cleanQuery}/`) ||
                cleanPath.startsWith(`${cleanQuery}/`) ||
                mapped.startsWith(`${cleanQuery}/`) ||
                (mapped !== "" && cleanQuery.startsWith(`${mapped}/`))
              );
            });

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

