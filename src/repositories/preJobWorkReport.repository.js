import prisma from "../config/prisma.js";

async function safeQuery(sql, params = []) {
  try {
    return await prisma.$queryRawUnsafe(sql, ...params);
  } catch {
    return [];
  }
}

function parseJsonArray(raw) {
  if (Array.isArray(raw)) return raw;
  if (typeof raw !== "string" || !raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export const getPreJobWorkReportRepo = async (userId) => {
  const orders = await safeQuery(
    `SELECT "id", "orderNo", "orderDate", "expRequiredDate", "processName", "partyName", "itemsJson"
     FROM "PreJobWorkOrder"
     WHERE "userId" = $1
     ORDER BY "createdAt" DESC`,
    [userId]
  );

  const returns = await safeQuery(
    `SELECT "id", "pjwrNo", "returnDate", "partyName", "itemsJson"
     FROM "PreJobWorkReturn"
     WHERE "userId" = $1
     ORDER BY "createdAt" DESC`,
    [userId]
  );

  const groups = new Map();

  for (const ord of orders || []) {
    const items = parseJsonArray(ord.itemsJson);
    for (const it of items) {
      const partyName = String(ord.partyName || "-").trim() || "-";
      const designSku = String(it.designMaterial || "-").trim() || "-";
      const key = `${partyName.toLowerCase()}__${designSku.toLowerCase()}`;
      const qty = Number(it.orderQty || 0);
      const unit = String(it.unit || "MTR").toUpperCase();

      if (!groups.has(key)) {
        groups.set(key, {
          id: key,
          partyName,
          designSku,
          processName: String(ord.processName || "Pre Job Work"),
          materialSku: designSku,
          unit,
          orderQty: 0,
          consumedQty: 0,
          returnQty: 0,
          returnWeight: 0,
          shortQty: 0,
          shortPercent: 0,
          date: ord.orderDate || "",
          expRequiredDate: ord.expRequiredDate || "",
          pendingQty: 0,
          orderDetails: [],
          returnDetails: [],
        });
      }

      const g = groups.get(key);
      g.orderQty = Number((g.orderQty + qty).toFixed(2));
      if (!g.date && ord.orderDate) g.date = ord.orderDate;
      if (!g.expRequiredDate && ord.expRequiredDate) {
        g.expRequiredDate = ord.expRequiredDate;
      }
      g.orderDetails.push({
        no: ord.orderNo,
        date: ord.orderDate || "",
        expReqDate: ord.expRequiredDate || "",
        processName: ord.processName || "Pre Job Work",
        orderQty: qty,
        unit,
      });
    }
  }

  for (const ret of returns || []) {
    const items = parseJsonArray(ret.itemsJson);
    for (const it of items) {
      const partyName = String(ret.partyName || "-").trim() || "-";
      const designSku = String(it.designMaterial || "-").trim() || "-";
      const key = `${partyName.toLowerCase()}__${designSku.toLowerCase()}`;
      const retQty = Number(it.returnQty || 0);
      const conQty = Number(it.consumeQty || 0);
      const shtQty = Number(it.shortQty || 0);
      const shtPct = Number(it.shortPercent || 0);
      const rate = Number(it.processRate || it.rate || 0);
      const unit = String(it.unit || "MTR").toUpperCase();

      if (!groups.has(key)) {
        groups.set(key, {
          id: key,
          partyName,
          designSku,
          processName: String(it.processName || "Pre Job Work"),
          materialSku: designSku,
          unit,
          orderQty: 0,
          consumedQty: 0,
          returnQty: 0,
          returnWeight: 0,
          shortQty: 0,
          shortPercent: 0,
          date: ret.returnDate || "",
          expRequiredDate: "",
          pendingQty: 0,
          orderDetails: [],
          returnDetails: [],
        });
      }

      const g = groups.get(key);
      g.consumedQty = Number((g.consumedQty + conQty).toFixed(2));
      g.returnQty = Number((g.returnQty + retQty).toFixed(2));
      g.shortQty = Number((g.shortQty + shtQty).toFixed(2));
      if (ret.returnDate) g.date = ret.returnDate;
      g.returnDetails.push({
        no: ret.pjwrNo,
        date: ret.returnDate || "",
        consumedQty: conQty,
        returnQty: retQty,
        returnWeight: 0,
        shortPercent: shtPct,
        rate,
        unit,
      });
    }
  }

  const rows = Array.from(groups.values()).map((g) => {
    const base = g.consumedQty > 0 ? g.consumedQty : g.orderQty;
    const shortPercent =
      base > 0 ? Number(((g.shortQty / base) * 100).toFixed(2)) : 0;
    const pendingQty = Number((g.orderQty - g.returnQty).toFixed(2));
    return {
      ...g,
      shortPercent,
      pendingQty,
    };
  });

  return { rows };
};
