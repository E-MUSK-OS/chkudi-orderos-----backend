import { z } from "zod";
import prisma from "../config/prisma.js";
import { setTimeout as delay } from "node:timers/promises";
import { publicConfig, readPublicToken } from "../modules/amazon/auth/publicPolicy.js";
import { exchangeRefreshToken } from "../modules/amazon/client/spApiClient.js";
import { accountFilter, connected } from "../modules/amazon/orders/vendorPoSync.js";
import { amazonRead } from "../modules/amazon/orders/vendorOrders.js";
import { discoverCodes, fetchImportBatch, findLiveMatches, isVendorGroup } from "../modules/amazon/products/vendorListings.js";
import { saveVendorPage } from "../modules/amazon/products/saveVendorPage.js";

async function sources(userId) {
  const accounts = await prisma.marketplaceAccount.findMany({
    where: accountFilter(userId), select: { id: true, sellerCode: true },
  });
  if (!accounts.length) return [];
  const links = await prisma.vendorPoLink.findMany({
    where: { userId, accountId: { in: accounts.map(a => a.id) } },
    select: { accountId: true, vendorCode: true },
  });
  return accounts.flatMap(({ id, sellerCode }) => {
    const codes = links.filter(l => l.accountId === id && !isVendorGroup(l.vendorCode)).map(l => l.vendorCode);
    return (codes.length ? codes : [sellerCode]).map(code => ({ accountId: id, code }));
  });
}

export async function vendorSources(req, res, next) {
  try {
    const owner = req.actualUserId === req.user.id && req.user.isVerified;
    res.set("Cache-Control", "no-store").json({ sources: owner ? await sources(req.user.id) : [] });
  } catch (error) { next(error); }
}

const masterSku = z.string().trim().min(1).max(100).regex(/^[^,\r\n]+$/);
const requestSchema = z.object({
  accountId: z.string().min(1).max(100),
  vendorCode: z.string().min(1).max(64).optional(),
  code: z.string().regex(/^[a-zA-Z0-9._:-]{1,100}$/).refine(code => ![".", ".."].includes(code)),
  start: z.number().int().min(0),
  end: z.number().int().max(8640000000000000),
  pageToken: z.string().min(1).max(8192).optional(),
  selection: z.discriminatedUnion("mode", [
    z.object({ mode: z.literal("lookup"), skus: z.array(masterSku).min(1).max(20) }),
    z.object({ mode: z.literal("children"), skus: z.tuple([masterSku]) }),
    z.object({ mode: z.literal("find"), skus: z.array(masterSku).min(1).max(1000) }),
    z.object({ mode: z.literal("items"), skus: z.array(masterSku).min(1).max(20),
      identifiers: z.array(masterSku).min(1).max(20) }),
  ]).optional(),
}).strict().refine(v => v.start <= v.end);

// Reuse the grant across pages only while the same connection remains active.
const sessions = new Map();
async function vendorSession(account) {
  const config = publicConfig("VENDOR");
  const refresh = readPublicToken(config, account, account.connection);
  const version = account.connection.updatedAt.getTime();
  const cached = sessions.get(account.id);
  if (cached?.version === version && cached.expiresAt > Date.now() + 60000) return cached;
  const session = { ...await exchangeRefreshToken(refresh, config), version };
  for (const [id, value] of sessions) if (value.expiresAt <= Date.now()) sessions.delete(id);
  sessions.set(account.id, session);
  return session;
}

export async function importVendorProducts(req, res, next) {
  const userId = req.user.id;
  if (!userId || req.actualUserId !== userId || !req.user.isVerified) {
    return res.status(403).json({ message: "Only the verified Vendor account owner can import listings." });
  }
  const request = requestSchema.safeParse(req.body);
  if (!request.success) return res.status(400).json({ message: "Invalid import page." });
  const { accountId, code } = request.data;
  try {
    const [account, links] = await Promise.all([
      connected(userId, accountId),
      prisma.vendorPoLink.findMany({ where: { userId, accountId }, select: { vendorCode: true } }),
    ]);
    const codes = links.map(l => l.vendorCode).filter(c => !isVendorGroup(c));
    if (!(codes.length ? codes : [account.sellerCode]).includes(code)) {
      return res.status(403).json({ message: "Check your Amazon Vendor connection." });
    }
    let stage = "authorization";
    try {
      const session = await vendorSession(account);
      const read = async (path, params) => {
        for (let retry = 0; ; retry++) {
          try {
            return await amazonRead(session.accessToken, path, params);
          } catch (error) {
            if (retry >= 2 || ![429, 500, 502, 503, 504].includes(error.response?.status)) throw error;
            await delay(1000 * 2 ** retry);
          }
        }
      };
      let resolved = code;
      if (isVendorGroup(code)) {
        stage = "vendor code discovery";
        if (!session.codes?.length) session.codes = await discoverCodes(read);
        if (!session.codes.length) return res.status(422).json({
          message: "No Vendor code found in the last 28 days of purchase orders. Link your ordering Vendor code in Amazon PO settings.",
        });
        if (session.codes.length > 1 && !request.data.vendorCode) return res.json({ codes: session.codes });
        resolved = request.data.vendorCode ?? session.codes[0];
        if (!session.codes.includes(resolved)) return res.status(403).json({ message: "Refresh the Vendor account and retry." });
      }
      stage = "listings";
      const input = { ...request.data, code: resolved };
      res.set("Cache-Control", "no-store");
      if (input.selection?.mode === "find") return res.json(await findLiveMatches(input, read));
      const page = await fetchImportBatch(input, read);
      if ("split" in page) return res.json(page);
      stage = "save";
      const { products, ...summary } = page;
      return res.json({ ...summary, ...await saveVendorPage(userId, products) });
    } catch (error) {
      if (stage === "save") {
        if (error.message === "Product limit reached") return res.status(422).json({ message: "OrderOS product limit reached." });
        return next(error);
      }
      const status = error.response?.status;
      if (status === 401 || status === 403) sessions.delete(accountId);
      if (status === 429) return res.status(429).json({ message: "Amazon is busy. Retry the import shortly." });
      if (stage === "authorization" || status === 401) return res.status(422).json({ message: "Check your Amazon Vendor connection and reconnect if expired." });
      if (status === 403) return res.status(403).json({ message: `Amazon denied access to ${stage}. Check app permissions.` });
      if (status === 400) return res.status(422).json({ message: `Amazon rejected the ${stage} request. Check the ordering Vendor code and retry.` });
      return res.status(502).json({ message: `Amazon ${stage} could not be completed. Retry shortly.` });
    }
  } catch (error) { next(error); }
}
