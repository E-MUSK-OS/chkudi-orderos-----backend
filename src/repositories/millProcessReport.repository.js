import prisma from "../config/prisma.js";
import { ensureMillProcessOrderTable } from "./millProcessOrder.repository.js";
import { ensureMillProcessReturnTable } from "./millProcessReturn.repository.js";

async function safeQuery(sql, ...params) {
  try {
    const rows = await prisma.$queryRawUnsafe(sql, ...params);
    return Array.isArray(rows) ? rows : [];
  } catch {
    return [];
  }
}

const cleanText = (v) => String(v ?? "").trim();
const safeNumber = (v) => {
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n : 0;
};

export async function getMillProcessReportRepo(userId) {
  await Promise.all([
    ensureMillProcessOrderTable(),
    ensureMillProcessReturnTable(),
  ]);

  const [orders, returns] = await Promise.all([
    safeQuery(
      `SELECT "id", "orderNo", "orderDate", "expRequiredDate", "millProcess", "partyName", "items", "consumptionDetails"
       FROM "MillProcessOrder"
       WHERE "userId" = $1
       ORDER BY "orderDate" DESC, "createdAt" DESC`,
      userId
    ),
    safeQuery(
      `SELECT "id", "mprNo", "returnDate", "partyName", "items"
       FROM "MillProcessReturn"
       WHERE "userId" = $1
       ORDER BY "returnDate" DESC, "createdAt" DESC`,
      userId
    ),
  ]);

  const rows = [];

  for (const order of orders) {
    const orderItems = Array.isArray(order.items) ? order.items : [];
    const consList = Array.isArray(order.consumptionDetails)
      ? order.consumptionDetails
      : [];

    for (const [idx, item] of orderItems.entries()) {
      const designSku = cleanText(item?.designMaterial);
      const orderQty = safeNumber(item?.orderQty);
      const unit = cleanText(item?.unit) || "MTR";
      const stnNo = cleanText(item?.stnNo);
      const cons = consList.find(
        (c) => cleanText(c?.designMaterial).toLowerCase() === designSku.toLowerCase()
      );
      const materialSku = cleanText(cons?.materialName) || designSku;

      let consumedQty = 0;
      let returnQty = 0;
      const returnWeight = 0;
      const linkedReturns = [];

      for (const ret of returns) {
        const retItems = Array.isArray(ret.items) ? ret.items : [];
        for (const ri of retItems) {
          const sameOrder = cleanText(ri?.mpoNo) === cleanText(order.orderNo);
          const sameSku =
            !designSku ||
            cleanText(ri?.designMaterial).toLowerCase() === designSku.toLowerCase();
          if (sameOrder && sameSku) {
            const rQty = safeNumber(ri?.retQty);
            const cQty = safeNumber(ri?.conQty);
            const rShort = cQty > 0 ? Number(((Math.max(0, cQty - rQty) / cQty) * 100).toFixed(2)) : 0;
            const rRate = safeNumber(ri?.rate) || safeNumber(ri?.processRate);
            returnQty += rQty;
            consumedQty += cQty;
            linkedReturns.push({
              mprNo: cleanText(ret.mprNo),
              returnDate: ret.returnDate,
              retQty: rQty,
              conQty: cQty,
              returnWeight: 0,
              shortPercent: rShort,
              rate: rRate,
            });
          }
        }
      }

      if (consumedQty === 0) consumedQty = orderQty;
      const shortQty = Math.max(0, consumedQty - returnQty);
      const shortPercent =
        consumedQty > 0
          ? Number(((shortQty / consumedQty) * 100).toFixed(2))
          : 0;
      const pendingQty = Number(Math.max(0, orderQty - returnQty - shortQty).toFixed(2));

      rows.push({
        id: `${order.id}-${idx}`,
        orderNo: cleanText(order.orderNo),
        stnNo,
        partyName: cleanText(order.partyName),
        designSku,
        orderQty: Number(orderQty.toFixed(2)),
        unit,
        processName: cleanText(order.millProcess) || "Mill Process",
        materialSku,
        consumedQty: Number(consumedQty.toFixed(2)),
        returnQty: Number(returnQty.toFixed(2)),
        returnWeight: Number(returnWeight.toFixed(2)),
        shortPercent,
        orderDate: order.orderDate,
        expRequiredDate: order.expRequiredDate,
        pendingQty,
        linkedReturns,
      });
    }
  }

  return { rows };
}
