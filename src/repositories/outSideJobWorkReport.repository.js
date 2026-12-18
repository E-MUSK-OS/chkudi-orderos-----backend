import prisma from "../config/prisma.js";
import { ensureOutSideJobWorkOrderTable } from "./outSideJobWorkOrder.repository.js";
import { ensureOutSideJobWorkInvoiceTable } from "./outSideJobWorkInvoice.repository.js";

async function safeQuery(sql, params = []) {
  try {
    const rows = await prisma.$queryRawUnsafe(sql, ...params);
    return Array.isArray(rows) ? rows : [];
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

const cleanText = (v) => String(v ?? "").trim();
const safeNum = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

export const getOutSideJobWorkReportRepo = async (userId) => {
  await Promise.all([
    ensureOutSideJobWorkOrderTable(),
    ensureOutSideJobWorkInvoiceTable(),
  ]);

  const [orders, challans, invoices] = await Promise.all([
    safeQuery(
      `SELECT "id", "orderNo", "orderDate", "lotNo", "productSku", "partyId", "partyName", "orderQty", "receivedQty", "pendingQty", "status", "itemsJson"
       FROM "OutSideJobWorkOrder"
       WHERE "userId" = $1
       ORDER BY "createdAt" DESC`,
      [userId]
    ),
    safeQuery(
      `SELECT "id", "challanNo", "partyChallanNo", "challanDate", "partyName", "itemsJson"
       FROM "OutSideJobWorkChallan"
       WHERE "userId" = $1
       ORDER BY "createdAt" DESC`,
      [userId]
    ),
    safeQuery(
      `SELECT "id", "invoiceNo", "invoiceDate", "partyName", "partyChallanNos", "itemsJson"
       FROM "OutSideJobWorkInvoice"
       WHERE "userId" = $1
       ORDER BY "createdAt" DESC`,
      [userId]
    ),
  ]);

  const rows = [];

  for (const ord of orders || []) {
    const items = parseJsonArray(ord.itemsJson);
    const orderNo = cleanText(ord.orderNo);
    const orderDate = cleanText(ord.orderDate);
    const partyName = cleanText(ord.partyName) || "-";

    const effectiveItems =
      items.length > 0
        ? items
        : [
            {
              lotNo: ord.lotNo,
              productSku: ord.productSku,
              orderQty: ord.orderQty,
              receivedQty: ord.receivedQty,
              unit: "PCS",
            },
          ];

    for (const [idx, item] of effectiveItems.entries()) {
      const lotNo = cleanText(item?.lotNo || ord.lotNo);
      const productSku = cleanText(item?.productSku || item?.sku || ord.productSku);
      const orderQty = safeNum(item?.orderQty ?? ord.orderQty);
      const unit = cleanText(item?.unit || "PCS").toUpperCase() || "PCS";

      const returnDetails = [];
      let challanReturnQty = 0;

      for (const ch of challans || []) {
        const chItems = parseJsonArray(ch.itemsJson);
        for (const ci of chItems) {
          const sameOrder =
            !cleanText(ci?.orderNo) ||
            cleanText(ci?.orderNo).toLowerCase() === orderNo.toLowerCase();
          const sameLot =
            !lotNo ||
            !cleanText(ci?.lotNo) ||
            cleanText(ci?.lotNo).toLowerCase() === lotNo.toLowerCase();
          const sameSku =
            !productSku ||
            !cleanText(ci?.productSku) ||
            cleanText(ci?.productSku).toLowerCase() === productSku.toLowerCase();
          const sameParty =
            cleanText(ch.partyName).toLowerCase() === partyName.toLowerCase();

          if (sameParty && sameOrder && sameLot && sameSku) {
            const qty = safeNum(ci?.qty ?? ci?.returnQty ?? ci?.receivedQty);
            const shortQty = safeNum(ci?.shortQty);
            challanReturnQty += qty;
            returnDetails.push({
              no: cleanText(ch.challanNo),
              partyChallanNo: cleanText(ch.partyChallanNo),
              date: cleanText(ch.challanDate),
              qty,
              shortQty,
              rate: safeNum(ci?.rate),
              amount: safeNum(ci?.amount),
              unit,
              source: "Challan",
            });
          }
        }
      }

      if (returnDetails.length === 0) {
        for (const inv of invoices || []) {
          const invItems = parseJsonArray(inv.itemsJson);
          for (const ii of invItems) {
            const sameLot =
              !lotNo ||
              !cleanText(ii?.lotNo) ||
              cleanText(ii?.lotNo).toLowerCase() === lotNo.toLowerCase();
            const sameSku =
              !productSku ||
              !cleanText(ii?.productSku) ||
              cleanText(ii?.productSku).toLowerCase() === productSku.toLowerCase();
            const sameParty =
              cleanText(inv.partyName).toLowerCase() === partyName.toLowerCase();

            if (sameParty && sameLot && sameSku) {
              const qty = safeNum(ii?.qty);
              const shortQty = safeNum(ii?.shortQty);
              challanReturnQty += qty;
              returnDetails.push({
                no: cleanText(inv.invoiceNo),
                partyChallanNo: cleanText(ii?.partyChallanNo || inv.partyChallanNos),
                date: cleanText(inv.invoiceDate),
                qty,
                shortQty,
                rate: safeNum(ii?.rate),
                amount: safeNum(ii?.amount),
                unit,
                source: "Invoice",
              });
            }
          }
        }
      }

      const fallbackReceived =
        effectiveItems.length === 1
          ? safeNum(ord.receivedQty)
          : safeNum(item?.receivedQty);
      const returnQty = Number(
        (returnDetails.length > 0 ? challanReturnQty : fallbackReceived).toFixed(2)
      );
      const pendingQty = Number(Math.max(0, orderQty - returnQty).toFixed(2));
      const lastReturn = returnDetails[0] || null;
      const computedStatus =
        orderQty > 0 && pendingQty === 0
          ? "Completed"
          : returnQty > 0
            ? "Partial"
            : cleanText(ord.status) || "Pending";

      rows.push({
        id: `${ord.id}-${idx}`,
        orderNo,
        orderDate,
        partyName,
        lotNo: lotNo || "-",
        productSku: productSku || "-",
        orderQty: Number(orderQty.toFixed(2)),
        unit,
        returnNo: lastReturn ? lastReturn.no : "-",
        partyChallanNo: lastReturn ? lastReturn.partyChallanNo || "-" : "-",
        returnDate: lastReturn ? lastReturn.date : "",
        returnQty,
        pendingQty,
        status: computedStatus,
        returnDetails,
      });
    }
  }

  return { rows };
};
