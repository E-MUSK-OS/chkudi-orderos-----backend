import { basePrisma } from "../../../config/prisma.js";
import { publicConfig, readPublicToken } from "../auth/publicPolicy.js";
import { exchangeRefreshToken } from "../client/spApiClient.js";
import { connected, catalog } from "../orders/vendorPoSync.js";
import { key, requirePo } from "../orders/vendorPo.js";
import { dateRange, validDay, requestReport, fetchReport } from "./vendorReport.js";

const inventory = basePrisma.vendorInventory;
const scheduleDay = "daily"; // A separate per-account opt-in, never a stock snapshot.
const scheduler = () => process.env.AMAZON_SYNC_ENABLED !== "false";
const location = (accountId, day) => ({ accountId_day: { accountId, day } });
const pending = ["REQUESTING", "WAITING", "DOWNLOADING"];

async function token(account) {
  const config = publicConfig("VENDOR");
  return (await exchangeRefreshToken(readPublicToken(config, account, account.connection), config)).accessToken;
}

function failure(err) {
  const code = err.response?.status;
  if (code === 403) return "Amazon denied inventory access. Check Vendor Brand Analytics and reauthorize.";
  if (code === 429) return "Amazon request limit reached. Try again later.";
  if (code === 401 || err.poError) return "Reconnect this Vendor account in Amazon settings.";
  return "Could not retrieve this Amazon report. Retry or choose an earlier date.";
}

async function submit(account, day, automatic = false) {
  const accountId = account.id;
  const where = location(accountId, day);
  const job = await inventory.upsert({
    where, create: { accountId, day, status: "NEW" }, update: {}, select: { status: true, updatedAt: true },
  });
  if (pending.includes(job.status) || (automatic && job.status !== "NEW")) return;
  const claim = await inventory.updateMany({
    where: { accountId, day, status: job.status, updatedAt: job.updatedAt },
    data: { status: "REQUESTING", message: null, reportId: null },
  });
  if (!claim.count) return;
  try {
    const reportId = await requestReport(await token(account), day);
    await inventory.update({ where, data: { status: "WAITING", reportId } });
  } catch (err) {
    await inventory.update({ where, data: { status: "FAILED", message: failure(err) } });
  }
}

async function poll(job) {
  const { accountId, day, reportId, updatedAt, account } = job;
  const where = location(accountId, day);
  const claim = await inventory.updateMany({
    where: { accountId, day, status: "WAITING", updatedAt }, data: { status: "DOWNLOADING" },
  });
  if (!claim.count) return;
  try {
    const rows = await fetchReport(await token(await connected(account.userId, accountId)), reportId, day);
    if (!rows) return await inventory.update({ where, data: { status: "WAITING" } });
    await inventory.update({ where, data: { status: "DONE", rows, syncedAt: new Date(), message: null } });
  } catch (err) {
    await inventory.update({ where, data: { status: "FAILED", message: failure(err) } });
  }
}

const jobFields = { accountId: true, day: true, status: true, updatedAt: true,
  reportId: true, account: { select: { userId: true } } };

export async function inventoryAction(userId, { accountId, day, action, enabled }) {
  const account = await connected(userId, accountId);
  const range = dateRange();
  const schedule = location(accountId, scheduleDay);
  if (action === "schedule") {
    requirePo(typeof enabled === "boolean" && (!enabled || scheduler()), "Daily sync is unavailable.");
    if (enabled) await inventory.upsert({
      where: schedule, create: { accountId, day: scheduleDay, status: "DAILY" }, update: {},
    });
    else await inventory.deleteMany({ where: { accountId, day: scheduleDay } });
  }
  const previous = await inventory.findFirst({
    where: { accountId, day: { not: scheduleDay } }, orderBy: { day: "desc" }, select: { day: true },
  });
  day = day ?? previous?.day ?? range.max;
  requirePo(validDay(day, range), "Choose an available Amazon report date.");
  const where = location(accountId, day);
  if (action === "sync") await submit(account, day);
  if (action === "poll") {
    const job = await inventory.findUnique({ where, select: jobFields });
    if (job?.status === "WAITING" && Date.now() - job.updatedAt.getTime() >= 10000) await poll(job);
  }
  const [snapshot, daily, history] = await Promise.all([
    inventory.findUnique({ where }), inventory.findUnique({ where: schedule }),
    inventory.findMany({ where: { accountId, day: { not: scheduleDay } }, orderBy: { day: "desc" },
      take: 60, select: { day: true, status: true } }),
  ]);
  const rows = snapshot?.rows ?? [];
  const index = rows.length ? await catalog(userId, [{
    orderDetails: { items: rows.map(r => ({ amazonProductIdentifier: r.asin })) },
  }]) : new Map();
  return { ...range, day, history, scheduler: scheduler(), daily: !!daily,
    pending: pending.includes(snapshot?.status), message: snapshot?.message, syncedAt: snapshot?.syncedAt,
    rows: rows.map(row => {
      const p = index.get(key(row.asin));
      return { ...row, product: p?.productName, sku: p?.sku || p?.masterSku };
    }),
  };
}

export async function runDailyInventory() {
  const schedules = await inventory.findMany({ where: { status: "DAILY",
    account: { isActive: true, connectionStatus: "CONNECTED" } }, select: jobFields });
  for (const job of schedules) {
    try { await submit(await connected(job.account.userId, job.accountId), dateRange().max, true); }
    catch { console.warn("Vendor daily inventory sync could not start"); }
  }
}

export async function pollInventory() {
  await inventory.updateMany({
    where: { status: { in: ["REQUESTING", "DOWNLOADING"] }, updatedAt: { lt: new Date(Date.now() - 180000) } },
    data: { status: "FAILED", message: "Sync interrupted. Please retry." },
  });
  const jobs = await inventory.findMany({
    where: { status: "WAITING", updatedAt: { lt: new Date(Date.now() - 10000) } },
    select: jobFields, orderBy: { updatedAt: "asc" }, take: 25,
  });
  for (const job of jobs) await poll(job);
}
