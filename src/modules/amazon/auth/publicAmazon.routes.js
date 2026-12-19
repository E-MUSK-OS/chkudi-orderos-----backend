import { Router } from "express";
import axios from "axios";
import prisma from "../../../config/prisma.js";
import { verifyJWT } from "../../../middleware/auth.middleware.js";
import { LWA_TOKEN_URL, MARKETPLACE_IDS } from "../common/constants.js";
import { encryptToken } from "../common/crypto.js";
import { clearAmazonToken, exchangeRefreshToken } from "../client/spApiClient.js";
import { saveParticipations, disconnectAmazonAccount } from "./amazonAuth.service.js";
import { apiCallbackUri, publicConfig, startConsent, checkConsent, readPublicToken } from "./publicPolicy.js";
import { vendorOrders, amazonRead } from "../orders/vendorOrders.js";
import { poHandler, runSync, saveLink, settings } from "../orders/vendorPoSync.js";
import { handleAcknowledgement } from "../orders/vendorAck.js";
import { inventoryAction } from "../inventory/vendorInventory.js";
import { analyticsAction, salesDashboardAction } from "../sales/vendorSales.js";
import { vendorOperations } from "../orders/vendorOperations.js";
import { activityError } from "../orders/vendorActivity.js";

const router = Router();
const india = MARKETPLACE_IDS.IN.id;
const vendorFilter = userId => ({ userId, marketplace: { marketplaceCode: "AMAZON_VENDOR", isActive: true } });

router.use(verifyJWT, (req, res, next) => {
  res.set("Cache-Control", "no-store");
  if (!req.user.id || req.actualUserId !== req.user.id || !req.user.isVerified) return res.sendStatus(403);
  next();
});

router.post("/vendor-operations", async (req, res) => {
  try {
    res.json(await vendorOperations(req.user.id, req.body ?? {}));
  } catch (err) {
    res.status(422).json({ message: activityError(err, req.body?.view) });
  }
});
router.post("/inventory", async (req, res) => {
  try {
    res.json(await inventoryAction(req.user.id, req.body ?? {}));
  } catch (err) {
    res.status(422).json({ message: err.poError ? err.message : "Could not load Vendor inventory. Check database setup and retry." });
  }
});
router.post("/vendor-analytics", async (req, res) => {
  try {
    res.json(await analyticsAction(req.user.id, req.body ?? {}));
  } catch (err) {
    res.status(422).json({ message: err.poError ? err.message : "Could not load Vendor analytics." });
  }
});
router.post("/sales-dashboard", async (req, res) => {
  try {
    res.json(await salesDashboardAction(req.user.id, req.body ?? {}));
  } catch (err) {
    res.status(422).json({ message: err.poError ? err.message : "Could not load Vendor sales dashboard. Check database setup and retry." });
  }
});
router.post("/po/settings", poHandler((userId, body) => settings(userId, body.storeId)));
router.post("/po/link", poHandler(saveLink));
router.post("/po/sync", poHandler(runSync));
router.post("/po/acknowledge", poHandler((userId, body) => handleAcknowledgement(userId, body, true)));
router.post("/po/status", poHandler((userId, body) => handleAcknowledgement(userId, body)));

router.get("/", async (req, res) => {
  const vendors = await prisma.marketplaceAccount.findMany({
    where: { ...vendorFilter(req.user.id), isActive: true, connectionStatus: "CONNECTED",
      connection: { status: "CONNECTED", userId: req.user.id, encryptedRefreshToken: { not: null } } },
    select: { id: true, sellerCode: true },
  });
  const seller = publicConfig("SELLER");
  const vendor = publicConfig("VENDOR");
  res.json({ vendors, SELLER: !!seller, VENDOR: !!vendor, redirectUri: vendor?.redirect ?? seller?.redirect });
});

router.post("/start", (req, res) => {
  const config = publicConfig(req.body.kind);
  if (!config) return res.sendStatus(503);
  res.json(startConsent(config, req.user.id));
});

router.post("/complete", async (req, res) => {
  const { kind, code, partnerId } = req.body;
  const userId = req.user.id;
  const config = publicConfig(kind);
  if (!config || !checkConsent(config, userId, req.body) || typeof code !== "string" ||
      !code || code.length > 4096 || typeof partnerId !== "string" ||
      !/^[a-zA-Z0-9._:-]{1,100}$/.test(partnerId)) return res.sendStatus(400);
  const redirectUri = req.body.viaApi === true ? apiCallbackUri() : config.redirect;
  if (!redirectUri) return res.sendStatus(503);
  const seller = kind === "SELLER";
  try {
    const { data } = await axios.post(LWA_TOKEN_URL, new URLSearchParams({
      grant_type: "authorization_code", code, client_id: config.clientId,
      client_secret: config.clientSecret, redirect_uri: redirectUri,
    }), { timeout: 15000, maxRedirects: 0 });
    if (!data?.refresh_token || !data?.access_token) return res.sendStatus(502);
    let participations;
    if (seller) {
      const result = await amazonRead(data.access_token, "/sellers/v1/marketplaceParticipations");
      participations = result.payload.filter(p => p.marketplace?.id === india && p.participation?.isParticipating);
      if (!participations.length) return res.status(422).json({ message: "No active India marketplace." });
    } else {
      // Validate at least one Vendor program before saving the grant.
      try { await vendorOrders(data.access_token, "PROCUREMENT", amazonRead, 1); }
      catch { await vendorOrders(data.access_token, "DIRECT", amazonRead, 1); }
    }
    const id = await prisma.$transaction(async db => {
      const marketplaceCode = seller ? "AMAZON" : "AMAZON_VENDOR";
      const marketplace = await db.marketplace.upsert({
        where: { marketplaceCode }, update: {},
        create: { marketplaceCode, marketplaceName: seller ? "Amazon" : "Amazon Vendor Central" },
      });
      if (!marketplace.isActive) throw Error("Disabled marketplace");
      const identity = { userId, marketplaceId: marketplace.id, sellerCode: partnerId };
      const existing = await db.marketplaceAccount.findUnique({
        where: { userId_marketplaceId_sellerCode: identity }, include: { connection: true },
      });
      if (existing && (!existing.isActive || existing.connection?.userId !== userId ||
          existing.connection.tokenMetadata?.source !== "PUBLIC_OAUTH")) return null;
      const account = existing || await db.marketplaceAccount.create({
        data: { ...identity, sellerName: (seller ? "Seller " : "Vendor ") + partnerId,
          amazonSellerId: seller ? partnerId : null },
      });
      const encryptedRefreshToken = encryptToken(JSON.stringify({
        token: data.refresh_token, userId, kind, appId: config.appId, accountId: account.id, partnerId,
      }));
      const connection = {
        userId, encryptedRefreshToken, status: "CONNECTED", environment: "PRODUCTION",
        tokenMetadata: { source: "PUBLIC_OAUTH", kind }, credentials: {}, marketplaceRegion: "EU",
        defaultMarketplaceId: india, authorizedAt: new Date(), lastConnectedAt: new Date(), lastError: null,
      };
      await db.marketplaceConnection.upsert({
        where: { marketplaceAccountId: account.id }, update: connection,
        create: { ...connection, marketplaceAccountId: account.id },
      });
      await db.marketplaceAccount.update({ where: { id: account.id }, data: { connectionStatus: "CONNECTED" } });
      if (seller) await saveParticipations(db, account.id, participations, india);
      await db.amazonSyncLog.create({ data: {
        userId, marketplaceAccountId: account.id, syncType: "AUTH_CONNECT", status: "SUCCESS",
        completedAt: new Date(), triggeredBy: "MANUAL", details: { kind },
      } });
      return account.id;
    }, { isolationLevel: "Serializable" });
    if (!id) return res.status(409).json({ message: "An existing account needs administrator review." });
    clearAmazonToken(id);
    res.json({ success: true });
  } catch {
    res.status(502).json({ message: "Amazon authorization failed. Check the account and app permissions." });
  }
});

router.post("/vendor-disconnect", async (req, res) => {
  const result = await disconnectAmazonAccount(req.user.id, req.body.id, prisma, true, "VENDOR");
  res.json(result);
});

router.post("/vendor-orders", async (req, res) => {
  const { id, program } = req.body;
  const config = publicConfig("VENDOR");
  if (!config || typeof id !== "string" || !["PROCUREMENT", "DIRECT"].includes(program)) return res.sendStatus(400);
  const account = await prisma.marketplaceAccount.findFirst({
    where: { ...vendorFilter(req.user.id), id, isActive: true, connectionStatus: "CONNECTED",
      connection: { userId: req.user.id, status: "CONNECTED", environment: "PRODUCTION" } },
    include: { connection: true },
  });
  if (!account) return res.sendStatus(404);
  try {
    const token = readPublicToken(config, account, account.connection);
    const { accessToken } = await exchangeRefreshToken(token, config);
    res.json(await vendorOrders(accessToken, program));
  } catch (err) {
    if (err.response?.status === 403) {
      const name = program === "DIRECT" ? "Direct Fulfillment" : "Purchase Orders";
      return res.status(403).json({
        message: `Amazon denied access to ${name}. Check your Vendor permissions and app authorization.`,
      });
    }
    res.status(502).json({ message: "Could not read Vendor orders. Retry or reconnect your account." });
  }
});

export default router;
