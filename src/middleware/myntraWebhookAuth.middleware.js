import prisma from "../config/prisma.js";

/**
 * Authenticates incoming Myntra outbound/webhook requests.
 * Supports:
 * 1. `x-api-key` matching MYNTRA_WEBHOOK_API_KEY (used by internal/mock webhooks & Postman tests)
 * 2. `access_token` matching a connected Myntra account's token (used by Myntra PPMP v4 outbound calls)
 * 3. `GET/POST /storefront/v4/packet/downloadinvoice/:packetId` when no auth header is sent (per Myntra v4 spec)
 */
export const verifyMyntraWebhookAuth = async (req, res, next) => {
  try {
    const configuredKey = process.env.MYNTRA_WEBHOOK_API_KEY;
    const providedKey = req.headers["x-api-key"] ? String(req.headers["x-api-key"]).trim() : "";
    const providedToken = req.headers["access_token"]
      ? String(req.headers["access_token"]).trim()
      : "";
    const partnerStore = req.headers["x-partner-store"]
      ? String(req.headers["x-partner-store"]).trim().toUpperCase()
      : "";

    if (partnerStore && partnerStore !== "MYNTRA") {
      return res.status(401).json({
        success: false,
        message: "Invalid x-partner-store header for Myntra webhook.",
      });
    }

    if (providedKey) {
      if (!configuredKey || providedKey !== configuredKey) {
        return res.status(401).json({
          success: false,
          message: "Invalid x-api-key for Myntra webhook.",
        });
      }
      return next();
    }

    if (providedToken) {
      const accounts = await prisma.marketplaceAccount.findMany({
        where: {
          marketplace: { marketplaceCode: "MYNTRA" },
          isActive: true,
          connectionStatus: "CONNECTED",
        },
        include: { connection: true },
      });

      const matched = accounts.find((acc) => {
        const meta = acc?.connection?.tokenMetadata;
        const creds = acc?.connection?.credentials;
        const storedToken =
          (meta && typeof meta === "object" ? meta.accessToken : null) ||
          (creds && typeof creds === "object" ? creds.accessToken : null);
        return storedToken && String(storedToken).trim() === providedToken;
      });

      if (!matched) {
        return res.status(401).json({
          success: false,
          message: "Invalid access_token for Myntra webhook.",
        });
      }
      req.myntraOwner = { userId: matched.userId, marketplaceAccountId: matched.id };
      return next();
    }

    if (req.path.startsWith("/storefront/v4/packet/downloadinvoice/")) {
      return next();
    }

    if (configuredKey) {
      return res.status(401).json({
        success: false,
        message: "Missing x-api-key or access_token for Myntra webhook.",
      });
    }

    return next();
  } catch (err) {
    return next(err);
  }
};
