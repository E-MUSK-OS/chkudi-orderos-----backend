import { basePrisma } from "../../../config/prisma.js";
import { publicConfig, readPublicToken } from "../auth/publicPolicy.js";
import { exchangeRefreshToken } from "../client/spApiClient.js";
import { connected, catalog } from "../orders/vendorPoSync.js";
import { key, requirePo } from "../orders/vendorPo.js";
import { dateRange, validDay } from "../inventory/vendorReport.js";
import { analyticsKey, analyticsRequest, analyticsRows, withConversion } from "./vendorAnalytics.js";
import { createVendorReport, downloadVendorReport, requestSalesReport, fetchSalesReport, fetchDirectSales } from "./vendorSalesReport.js";

const salesTable = basePrisma.vendorSales;
const viewDay = "view"; // Per-account cached distributorView ("MANUFACTURING" | "SOURCING").
const pending = ["REQUESTING", "WAITING", "DOWNLOADING"];
const location = (accountId, day) => ({ accountId_day: { accountId, day } });

async function saveView(accountId, view) {
  if (view !== "MANUFACTURING" && view !== "SOURCING") return;
  await salesTable.upsert({
    where: location(accountId, viewDay),
    create: { accountId, day: viewDay, status: view },
    update: { status: view },
  });
}

async function token(account) {
  const config = publicConfig("VENDOR");
  return (await exchangeRefreshToken(readPublicToken(config, account, account.connection), config)).accessToken;
}

function failure(err) {
  const code = err.response?.status;
  if (code === 403) return "Amazon denied report access. Check Brand Analytics and any required real-time access for this Vendor account.";
  if (code === 429) return "Amazon request limit reached. Try again later.";
  if (code === 401 || err.poError) return "Reconnect this Vendor account in Amazon settings.";
  return "Could not retrieve this Amazon report. Check report availability and retry.";
}

async function submit(account, day, automatic = false) {
  const accountId = account.id;
  const where = location(accountId, day);
  const job = await salesTable.upsert({
    where, create: { accountId, day, status: "NEW" }, update: {}, select: { status: true, updatedAt: true },
  });
  if (pending.includes(job.status) || (automatic && job.status !== "NEW")) return;
  const claim = await salesTable.updateMany({
    where: { accountId, day, status: job.status, updatedAt: job.updatedAt },
    data: { status: "REQUESTING", message: null, reportId: null },
  });
  if (!claim.count) return;
  try {
    const tok = await token(account);
    if (day.startsWith("analytics:")) {
      const [, kind, date] = day.split(":");
      const reportId = await createVendorReport(tok, analyticsRequest(kind, date));
      return await salesTable.update({ where, data: { status: "WAITING", reportId } });
    }
    const saved = await salesTable.findUnique({ where: location(accountId, viewDay), select: { status: true } });
    let view = saved?.status === "MANUFACTURING" || saved?.status === "SOURCING" ? saved.status : "MANUFACTURING";
    let reportId;
    try {
      reportId = await requestSalesReport(tok, day, view);
    } catch (err) {
      const code = err.response?.status;
      if (view === "MANUFACTURING" && (code === 400 || code === 403)) {
        view = "SOURCING";
        await saveView(accountId, view);
        reportId = await requestSalesReport(tok, day, view);
      } else {
        throw err;
      }
    }
    await salesTable.update({ where, data: { status: "WAITING", reportId, message: view === "SOURCING" ? "SOURCING" : null } });
  } catch (err) {
    await salesTable.update({ where, data: { status: "FAILED", message: failure(err) } });
  }
}

async function poll(job) {
  const { accountId, day, reportId, updatedAt, account, message } = job;
  const where = location(accountId, day);
  const claim = await salesTable.updateMany({
    where: { accountId, day, status: "WAITING", updatedAt }, data: { status: "DOWNLOADING" },
  });
  if (!claim.count) return;
  try {
    const tok = await token(await connected(account.userId, accountId));
    if (day.startsWith("analytics:")) {
      const [, kind, date] = day.split(":");
      const json = await downloadVendorReport(tok, reportId);
      if (json === null) return await salesTable.update({ where, data: { status: "WAITING" } });
      const rows = json === undefined ? [] : analyticsRows(json, kind, date);
      return await salesTable.update({ where, data: { status: "DONE", rows, syncedAt: new Date(), message: null } });
    }
    const result = await fetchSalesReport(tok, reportId, day);
    if (!result) return await salesTable.update({ where, data: { status: "WAITING" } });
    // If MANUFACTURING returned empty, remember SOURCING for this account and fall back once.
    if (result.rows.length === 0 && result.view !== "SOURCING" && message !== "SOURCING") {
      await saveView(accountId, "SOURCING");
      const fallbackId = await requestSalesReport(tok, day, "SOURCING");
      return await salesTable.update({
        where, data: { status: "WAITING", reportId: fallbackId, message: "SOURCING" },
      });
    }
    if (result.rows.length > 0 && result.view) await saveView(accountId, result.view);
    await salesTable.update({ where, data: { status: "DONE", rows: result.rows, syncedAt: new Date(), message: null } });
  } catch (err) {
    await salesTable.update({ where, data: { status: "FAILED", message: failure(err) } });
  }
}

const jobFields = {
  accountId: true, day: true, status: true, updatedAt: true,
  reportId: true, message: true, account: { select: { userId: true } },
};

async function enrichRows(userId, rows, getIds) {
  if (!rows.length) return rows;
  const index = await catalog(userId, [{
    orderDetails: { items: rows.flatMap(getIds) },
  }]);
  return rows.map(row => {
    const p = index.get(key(row.asin)) || (row.vendorSku ? index.get(key(row.vendorSku)) : undefined);
    return { ...row, product: p?.productName, sku: p?.sku || p?.masterSku };
  });
}

export async function analyticsAction(userId, { accountId, kind, day, action = "read" }) {
  const account = await connected(userId, accountId);
  const range = dateRange();
  day ??= range.max;
  requirePo(validDay(day, range), "Choose an available Amazon report date.");
  const reportKey = analyticsKey(kind, day);
  requirePo(reportKey && ["read", "sync", "poll"].includes(action), "Choose a valid analytics report.");
  const keys = kind === "traffic" ? [reportKey, day] : [reportKey];
  const snapshots = [];
  for (const key of keys) {
    const where = location(accountId, key);
    let job = await salesTable.findUnique({ where });
    if (action === "sync" && (key === reportKey || !job?.syncedAt)) {
      await submit(account, key);
    } else if (action === "poll" && job?.status === "WAITING" && Date.now() - job.updatedAt.getTime() >= 10000) {
      await poll({ ...job, account });
    }
    if (action !== "read") job = await salesTable.findUnique({ where });
    snapshots.push(job);
  }
  const [report, sales] = snapshots;
  let rows = report?.rows ?? [];
  if (kind === "traffic") rows = withConversion(rows, sales?.rows ?? []);
  rows = await enrichRows(userId, rows, row => [{ amazonProductIdentifier: row.asin }]);
  return {
    ...range, day, rows, syncedAt: report?.syncedAt,
    pending: snapshots.some(job => pending.includes(job?.status)),
    message: report?.status === "FAILED" ? report.message :
      sales?.status === "FAILED" ? "Sales for conversion unavailable. " + sales.message : null,
  };
}

export async function salesDashboardAction(userId, { accountId, day, action, dfDays, includeDf }) {
  const account = await connected(userId, accountId);
  const range = dateRange();
  const previous = await salesTable.findFirst({
    where: { accountId, day: { gte: range.min, lte: range.max } }, orderBy: { day: "desc" }, select: { day: true },
  });
  day = day ?? previous?.day ?? range.max;
  requirePo(validDay(day, range), "Choose an available Amazon report date.");
  const where = location(accountId, day);

  if (action === "sync") await submit(account, day);
  if (action === "poll") {
    const job = await salesTable.findUnique({ where, select: jobFields });
    if (job?.status === "WAITING" && Date.now() - job.updatedAt.getTime() >= 10000) await poll(job);
  }

  let direct = null;
  let dfError = null;
  if (action === "df" || includeDf === true) {
    try {
      const df = await fetchDirectSales(await token(account), dfDays ?? 7);
      const items = await enrichRows(userId, df.items, r => [
        { amazonProductIdentifier: r.asin, vendorProductIdentifier: r.vendorSku },
      ]);
      direct = { ...df, items };
    } catch (err) {
      const code = err.response?.status;
      dfError = code === 403
        ? "Amazon denied Direct Fulfillment access (403). Check Direct Fulfillment permission."
        : code === 429
          ? "Amazon Direct Fulfillment rate limit reached. Try again later."
          : "Could not load Direct Fulfillment orders.";
    }
  }

  const [snapshot, history] = await Promise.all([
    salesTable.findUnique({ where }),
    salesTable.findMany({
      where: { accountId, day: { gte: range.min, lte: range.max } }, orderBy: { day: "desc" },
      take: 60, select: { day: true, status: true },
    }),
  ]);

  const rawRows = Array.isArray(snapshot?.rows) ? snapshot.rows : [];
  const rows = await enrichRows(userId, rawRows, r => [{ amazonProductIdentifier: r.asin }]);

  return {
    ...range,
    day,
    history,
    pending: pending.includes(snapshot?.status),
    message: snapshot?.status === "FAILED" ? snapshot?.message : null,
    syncedAt: snapshot?.syncedAt,
    rows,
    direct,
    dfError,
  };
}

export async function runDailySales() {
  const accounts = await basePrisma.marketplaceAccount.findMany({
    where: {
      isActive: true,
      connectionStatus: "CONNECTED",
      marketplace: { marketplaceCode: "AMAZON_VENDOR", isActive: true },
      connection: { status: "CONNECTED", environment: "PRODUCTION", encryptedRefreshToken: { not: null } },
    },
    select: { id: true, userId: true },
  });
  const day = dateRange().max;
  for (const acc of accounts) {
    try { await submit(await connected(acc.userId, acc.id), day, true); }
    catch { console.warn("Vendor daily sales sync could not start"); }
  }
}

export async function pollSales() {
  await salesTable.updateMany({
    where: { status: { in: ["REQUESTING", "DOWNLOADING"] }, updatedAt: { lt: new Date(Date.now() - 180000) } },
    data: { status: "FAILED", message: "Sync interrupted. Please retry." },
  });
  const jobs = await salesTable.findMany({
    where: { status: "WAITING", updatedAt: { lt: new Date(Date.now() - 10000) } },
    select: jobFields, orderBy: { updatedAt: "asc" }, take: 25,
  });
  for (const job of jobs) await poll(job);
}
