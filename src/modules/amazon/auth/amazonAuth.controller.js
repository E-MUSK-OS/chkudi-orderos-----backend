import {
  generateAmazonAuthUrl,
  handleAmazonOAuthCallback,
  disconnectAmazonAccount,
  getAmazonAccountsStatus,
} from "./amazonAuth.service.js";
import { amazonLogger } from "../common/logger.js";

/**
 * GET /api/v1/amazon/auth/login
 * Generates the Amazon OAuth authorization consent URL.
 */
export async function getAmazonAuthUrlController(req, res, next) {
  try {
    const userId = req.user.id;
    const { marketplaceAccountId, region, isBeta } = req.query;

    const result = generateAmazonAuthUrl({
      userId,
      marketplaceAccountId,
      region,
      isBeta: isBeta === "true",
    });

    return res.status(200).json({
      success: true,
      message: "Amazon authorization URL generated successfully.",
      data: result,
    });
  } catch (error) {
    next(error);
  }
}

/**
 * GET /api/v1/amazon/auth/callback
 * Handles redirect from Amazon Seller Central OAuth.
 */
export async function handleAmazonOAuthCallbackController(req, res) {
  const frontendUrl = process.env.FRONTEND_URL || "https://netuorderos.io";
  const { spapi_oauth_code, state, selling_partner_id, error, error_description } = req.query;

  try {
    if (error) {
      amazonLogger.error("Amazon OAuth returned error parameter", { error, error_description });
      const errMsg = encodeURIComponent(error_description || error || "Amazon authorization was denied or failed.");
      return res.redirect(`${frontendUrl}/dashboard/settings/amazon?status=error&message=${errMsg}`);
    }

    if (!spapi_oauth_code || !state) {
      return res.redirect(
        `${frontendUrl}/dashboard/settings/amazon?status=error&message=${encodeURIComponent("Missing authorization code or state from Amazon.")}`
      );
    }

    const result = await handleAmazonOAuthCallback({
      code: spapi_oauth_code,
      state,
      sellingPartnerId: selling_partner_id,
    });

    amazonLogger.info("Amazon OAuth successfully completed", {
      sellerId: result.sellerId,
      accountId: result.account?.id,
    });

    return res.redirect(
      `${frontendUrl}/dashboard/settings/amazon?status=success&sellerId=${encodeURIComponent(result.sellerId || "")}&accountId=${encodeURIComponent(result.account?.id || "")}`
    );
  } catch (err) {
    amazonLogger.error("Failed to process Amazon OAuth callback", { error: err.message });
    return res.redirect(
      `${frontendUrl}/dashboard/settings/amazon?status=error&message=${encodeURIComponent(err.message || "Failed to complete Amazon authorization.")}`
    );
  }
}

/**
 * GET /api/v1/amazon/auth/status
 * Fetches status of all Amazon seller accounts for the logged-in user.
 */
export async function getAmazonAuthStatusController(req, res, next) {
  try {
    const userId = req.user.id;
    const accounts = await getAmazonAccountsStatus(userId);

    return res.status(200).json({
      success: true,
      data: accounts,
    });
  } catch (error) {
    next(error);
  }
}

/**
 * POST /api/v1/amazon/auth/disconnect
 * Disconnects an Amazon seller account.
 */
export async function disconnectAmazonAccountController(req, res, next) {
  try {
    const userId = req.user.id;
    const { marketplaceAccountId } = req.body;

    if (!marketplaceAccountId) {
      return res.status(400).json({
        success: false,
        message: "marketplaceAccountId is required.",
      });
    }

    const result = await disconnectAmazonAccount(userId, marketplaceAccountId);
    return res.status(200).json(result);
  } catch (error) {
    next(error);
  }
}

/**
 * POST /api/v1/amazon/auth/reconnect
 * Initiates re-authorization for an existing Amazon account.
 */
export async function reconnectAmazonAccountController(req, res, next) {
  try {
    const userId = req.user.id;
    const { marketplaceAccountId, region } = req.body;

    if (!marketplaceAccountId) {
      return res.status(400).json({
        success: false,
        message: "marketplaceAccountId is required.",
      });
    }

    const authUrlData = generateAmazonAuthUrl({
      userId,
      marketplaceAccountId,
      region,
    });

    return res.status(200).json({
      success: true,
      message: "Reconnect authorization URL generated.",
      data: authUrlData,
    });
  } catch (error) {
    next(error);
  }
}
