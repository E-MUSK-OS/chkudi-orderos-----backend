import { orderRoutes } from "./orderRoutes.js";
import { settings, syncSeller } from "./settings.js";
import { Router } from "express";
import { randomBytes } from "node:crypto";
import { z } from "zod";
import { basePrisma } from "../../config/prisma.js";
import { verifyJWT } from "../../middleware/auth.middleware.js";
import { verifyCsrfAndOrigin } from "../../middleware/csrf.middleware.js";
import {
  authorizationUrl,
  config,
  decrypt,
  digest,
  encrypt,
  environments,
  identity,
  profile,
} from "./client.js";

const scope = (req) => ({ userId: req.actualUserId, workspaceId: req.workspaceId });
const visible = {
  id: true,
  company: true,
  environment: true,
  status: true,
  checkedAt: true,
  verifiedAt: true,
};
const input = z
  .object({
    fromSettings: z.boolean().optional(),
    marketplaceAccountId: z.string().min(1),
    environment: z.enum(environments),
    email: z.string().trim().email().max(254),
  })
  .strict();

function finish(res, result) {
  const target = new URL(
    res.locals.fromSettings ? "/dashboard/settings/snapdeal" : "/dashboard/profile",
    process.env.FRONTEND_URL || "https://netuorderos.io",
  );
  if (!res.locals.fromSettings) target.hash = "marketplace-accounts";
  target.searchParams.set("snapdeal", result);
  return res.redirect(303, target.href);
}

export function snapdealRouter(db = basePrisma, authenticate = verifyJWT, check = profile) {
  const router = Router();
  const attempts = db.snapdealAttempt;
  const accounts = db.snapdealConnection;

  router.use((req, res, next) => {
    res.set({ "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" });
    if (/^\/callback(?:\/|$)/i.test(req.path)) {
      res.locals.fromSettings = req.path.endsWith("-settings");
      const params = new URLSearchParams(req.url.split("?").slice(1).join("?"));
      req.url = req.path;
      req.originalUrl = req.baseUrl + req.path;
      if (req.method !== "GET") return res.sendStatus(405);
      // Authentication failures must also leave the credential-bearing browser URL.
      res.json = () => finish(res, "session");
      if (params.size !== 1 || !/^[\x21-\x7e]+$/.test(params.get("authCode") || "")) {
        return finish(res, "invalid");
      }
      res.locals.sellerToken = params.get("authCode");
    }
    next();
  });
  router.use(authenticate);
  router.use("/:id/orders",orderRoutes(db));

  const seller = (req, id) =>
    db.marketplaceAccount.findFirst({
      where: { id, userId: req.workspaceId, marketplace: { marketplaceCode: "SNAPDEAL" } },
      select: { updatedAt: true, isActive: true, connectionStatus: true },
    });

  router.get("/settings", async (req, res) => {
    res.json(await settings(db, req.workspaceId, req.actualUserId));
  });

  router.post("/:id/sync/:operation", verifyCsrfAndOrigin, async (req, res) => {
    const actor = { workspaceId: req.workspaceId, actualUserId: req.actualUserId };
    const { status, ...result } = await syncSeller(db, actor, req.params.id, req.params.operation);
    res.status(status).json(result);
  });

  router.get("/:id", async (req, res) => {
    const row = await seller(req, req.params.id);
    if (!row) return res.sendStatus(404);
    const connection = await accounts.findFirst({
      where: { ...scope(req), marketplaceAccountId: req.params.id },
      select: visible,
    });
    if (!connection && row.connectionStatus !== "NOT_CONNECTED") return res.sendStatus(403);
    res.json({ connection, enabled: environments.filter((e) => config(e)) });
  });

  router.post("/authorize", verifyCsrfAndOrigin, async (req, res) => {
    const body = input.safeParse(req.body);
    if (!body.success) return res.sendStatus(400);
    const { environment, email, marketplaceAccountId } = body.data;
    const row = await seller(req, marketplaceAccountId);
    if (!row || !row.isActive) return res.sendStatus(404);
    if (row.connectionStatus !== "NOT_CONNECTED") return res.sendStatus(409);
    const cfg = config(environment);
    if (!cfg) return res.sendStatus(503);
    const account = { ...scope(req), environment, identity: identity(cfg, email) };
    if (await accounts.findFirst({ where: account, select: { id: true } })) return res.sendStatus(409);
    const state =
      environment + "-" + randomBytes(32).toString("hex") + (body.data.fromSettings ? "-settings" : "");
    await attempts.deleteMany({ where: { expiresAt: { lte: new Date() } } });
    await attempts.create({
      data: {
        ...account,
        marketplaceAccountId,
        accountUpdatedAt: row.updatedAt,
        digest: digest(cfg, state, req.sessionId),
        expiresAt: new Date(Date.now() + 600000),
      },
    });
    res.json({ url: authorizationUrl(cfg, state) });
  });

  router.get("/callback/:state", async (req, res) => {
    const { state } = req.params;
    if (!res.locals.sellerToken || !/^(sandbox|production)-[a-f0-9]{64}(?:-settings)?$/.test(state))
      return finish(res, "invalid");
    const environment = state.split("-")[0];
    const cfg = config(environment);
    if (!cfg) return finish(res, "unavailable");
    const where = { ...scope(req), environment, digest: digest(cfg, state, req.sessionId) };
    const attempt = await attempts.findFirst({ where });
    if (!attempt || attempt.expiresAt <= new Date()) return finish(res, "invalid");
    const token = res.locals.sellerToken;
    delete res.locals.sellerToken;
    const result = await check(cfg, token, attempt.identity);
    const account = {
      ...scope(req),
      marketplaceAccountId: attempt.marketplaceAccountId,
      environment,
      identity: attempt.identity,
    };
    const outcome = await db.$transaction(async (tx) => {
      const now = new Date();
      const consumed = await tx.snapdealAttempt.deleteMany({ where: { ...where, expiresAt: { gt: now } } });
      if (!consumed.count) return "invalid";
      if (result.status !== "verified") return result.status;
      const linked = await tx.marketplaceAccount.updateMany({
        where: {
          id: attempt.marketplaceAccountId,
          userId: req.workspaceId,
          isActive: true,
          updatedAt: attempt.accountUpdatedAt,
          connectionStatus: "NOT_CONNECTED",
          marketplace: { marketplaceCode: "SNAPDEAL" },
        },
        data: { connectionStatus: "CONNECTED" },
      });
      if (!linked.count) return "invalid";
      await tx.snapdealConnection.create({
        data: {
          ...account,
          ...result,
          encrypted: encrypt(cfg, account, token),
          verifiedAt: now,
          checkedAt: now,
        },
      });
      await tx.snapdealAttempt.deleteMany({ where: { marketplaceAccountId: attempt.marketplaceAccountId } });
      return "verified";
    });
    return finish(res, outcome);
  });

  router.patch("/:id/verify", verifyCsrfAndOrigin, async (req, res) => {
    const where = { ...scope(req), marketplaceAccountId: req.params.id };
    const account = await accounts.findFirst({ where });
    if (!account) return res.sendStatus(404);
    const cfg = config(account.environment);
    if (!cfg) return res.sendStatus(503);
    const result = await check(cfg, decrypt(cfg, account), account.identity);
    const now = new Date();
    const updated = await db.$transaction(async (tx) => {
      const changed = await tx.snapdealConnection.updateMany({
        where: { ...where, id: account.id, checkedAt: account.checkedAt },
        data: { ...result, checkedAt: now, ...(result.status === "verified" && { verifiedAt: now }) },
      });
      if (!changed.count) return false;
      await tx.marketplaceAccount.update({
        where: { id: req.params.id },
        data: { connectionStatus: result.status === "verified" ? "CONNECTED" : "FAILED" },
      });
      return true;
    });
    res.sendStatus(updated ? 204 : 409);
  });

  router.delete("/:id", verifyCsrfAndOrigin, async (req, res) => {
    const where = { ...scope(req), marketplaceAccountId: req.params.id };
    const removed = await db.$transaction(async (tx) => {
      const deleted = await tx.snapdealConnection.deleteMany({ where });
      if (!deleted.count) return false;
      await tx.snapdealAttempt.deleteMany({ where: { marketplaceAccountId: req.params.id } });
      await tx.marketplaceAccount.update({
        where: { id: req.params.id },
        data: { connectionStatus: "NOT_CONNECTED" },
      });
      return true;
    });
    res.sendStatus(removed ? 204 : 404);
  });

  router.use((req, res) =>
    /^\/callback(?:\/|$)/i.test(req.path) ? finish(res, "invalid") : res.sendStatus(404),
  );
  router.use((error, req, res, _next) => {
    if (req.path.toLowerCase().startsWith("/callback/")) {
      return finish(res, error.code === "P2002" ? "duplicate" : "unavailable");
    }
    res.sendStatus(503);
  });
  return router;
}

export default snapdealRouter();
