import { AsyncLocalStorage } from "node:async_hooks";

export const activityContextStorage = new AsyncLocalStorage();

export function getActivityContext() {
  return activityContextStorage.getStore() || null;
}

export const SENSITIVE_KEY_RE =
  /spapiOauthCode|spClientId|awsAccessKey|credentials|password|token|otp|secret|apikey|api_key|authorization|cookie|cvv|cardnumber|pin/i;

export const IGNORED_DIFF_FIELDS = new Set([
  "id",
  "userId",
  "workspaceId",
  "createdById",
  "ownerId",
  "createdAt",
  "updatedAt",
  "password",
  "tokenVersion",
  "lockedAt",
  "lockedReason",
  "minId",
  "mrnId",
  "invoiceId",
  "challanId",
  "orderId",
  "partyId",
  "materialId",
  "productId",
  "basketId",
  "batchId",
]);

export const CHILD_OR_JOIN_MODELS = new Set([
  "MaterialVariantAttribute",
  "ProductVariantAttribute",
  "MaterialAttribute",
  "ProductAttribute",
  "SalesInvoiceItem",
  "SalesChallanItem",
  "SalesOrderItem",
  "SalesCreditNoteItem",
  "PurchaseInvoiceItem",
  "PurchaseChallanItem",
  "PurchaseOrderItem",
  "PurchaseDebitNoteItem",
  "MaterialPurchaseInvoiceItem",
  "MaterialPurchaseChallanItem",
  "MaterialPurchaseOrderItem",
  "MaterialPurchaseDebitNoteItem",
  "MaterialIssueNoteItem",
  "MaterialReturnNoteItem",
  "StockTransferItem",
  "OrderItem",
  "Notification",
]);

export const SKIP_PRISMA_LOG_MODELS = new Set([
  "UserActivityLog",
  "UserSession",
  "RefreshToken",
  "RememberMeToken",
  "EmailOtp",
  "MyntraOrder",
  "MyntraReturn",
]);

export function formatFieldLabel(key) {
  return String(key)
    .replace(/([A-Z])/g, " $1")
    .replace(/[_-]+/g, " ")
    .replace(/^\w/, (c) => c.toUpperCase())
    .trim();
}

export function formatScalarValue(val) {
  if (val === undefined || val === null || val === "") return "-";
  if (typeof val === "boolean") return val ? "Yes" : "No";
  if (val instanceof Date) return val.toISOString().slice(0, 10);
  if (typeof val === "string" && /^\d{4}-\d{2}-\d{2}T/.test(val)) {
    return val.slice(0, 10);
  }
  if (typeof val === "number") return String(Number(val));
  if (typeof val === "object") {
    // Support Prisma Decimal (has toString / toNumber) without dumping internal object
    if (typeof val.toNumber === "function" || (val.d && val.e !== undefined && val.s !== undefined)) {
      return String(Number(val.toString()));
    }
    return JSON.stringify(val).slice(0, 100);
  }
  return String(val).trim().slice(0, 120);
}

export function areValuesEqual(rawBefore, rawAfter) {
  if (
    (rawBefore === undefined || rawBefore === null || rawBefore === "") &&
    (rawAfter === undefined || rawAfter === null || rawAfter === "")
  ) {
    return true;
  }
  const bStr = formatScalarValue(rawBefore);
  const aStr = formatScalarValue(rawAfter);
  if (bStr === aStr) return true;
  const n1 = Number(bStr);
  const n2 = Number(aStr);
  if (!Number.isNaN(n1) && !Number.isNaN(n2) && bStr !== "-" && aStr !== "-" && n1 === n2) {
    return true;
  }
  return false;
}

export function pickLabelFromObject(obj) {
  if (!obj || typeof obj !== "object") return null;
  if (Array.isArray(obj)) {
    if (obj.length === 0) return null;
    const first = pickLabelFromObject(obj[0]);
    if (!first) return null;
    return obj.length > 1 ? `${first} (+${obj.length - 1} more)` : first;
  }
  if (obj.invoiceNo) return `Invoice #${obj.invoiceNo}`;
  if (obj.challanNo) return `Challan #${obj.challanNo}`;
  if (obj.orderNo) return `Order #${obj.orderNo}`;
  if (obj.voucherNo !== undefined && obj.voucherNo !== null && obj.voucherNo !== "") {
    return `Voucher #${obj.voucherNo}`;
  }
  if (obj.creditNoteNo) return `Credit Note #${obj.creditNoteNo}`;
  if (obj.debitNoteNo) return `Debit Note #${obj.debitNoteNo}`;
  if (obj.minNo) return String(obj.minNo).startsWith("MIN") ? String(obj.minNo) : `MIN #${obj.minNo}`;
  if (obj.mrnNo) return String(obj.mrnNo).startsWith("MRN") ? String(obj.mrnNo) : `MRN #${obj.mrnNo}`;
  if (obj.stnOrderNo) return `STN #${obj.stnOrderNo}`;
  if (obj.remnantNo) return String(obj.remnantNo);
  if (obj.assessmentNo) return String(obj.assessmentNo);
  if (obj.qcNo) return String(obj.qcNo);
  if (obj.poNo) return `PO #${obj.poNo}`;
  if (obj.productSku && obj.lotNo) return `${obj.productSku} (${obj.lotNo})`;
  if (obj.variantSku) return String(obj.variantSku);
  if (obj.productSku) return String(obj.productSku);
  if (obj.sku) return String(obj.sku);
  if (obj.masterSku) return String(obj.masterSku);
  if (obj.lotNo) return String(obj.lotNo);
  if (obj.takaNo) return String(obj.takaNo);
  if (obj.soRefNo) return `SO #${obj.soRefNo}`;
  if (obj.referenceNo) return String(obj.referenceNo);
  if (obj.trackingId) return `Tracking ${obj.trackingId}`;
  if (obj.awb) return `AWB ${obj.awb}`;
  if (obj.basketName) return String(obj.basketName);
  if (obj.rackName) return String(obj.rackName);
  if (obj.rackCode) return String(obj.rackCode);
  if (obj.rackAddress) return String(obj.rackAddress);
  if (obj.marketplaceSubSku) return String(obj.marketplaceSubSku);
  if (obj.subSku) return String(obj.subSku);
  if (obj.asin) return `ASIN ${obj.asin}`;
  if (obj.fsn) return `FSN ${obj.fsn}`;
  if (obj.batchNumber) return String(obj.batchNumber);
  if (obj.batchId) return `Batch ${obj.batchId}`;
  if (obj.productName) return String(obj.productName);
  if (obj.materialName) return String(obj.materialName);
  if (obj.warehouseName) return String(obj.warehouseName);
  if (obj.branchName) return String(obj.branchName);
  if (obj.partyName) return String(obj.partyName);
  if (obj.fullName) return String(obj.fullName);
  if (obj.companyName) return String(obj.companyName);
  if (obj.accountName) return String(obj.accountName);
  if (obj.bankBookName) return String(obj.bankBookName);
  if (obj.operatorName && obj.employeeCode) return `${obj.operatorName} (${obj.employeeCode})`;
  if (obj.operatorName) return String(obj.operatorName);
  if (obj.employeeName && obj.employeeCode) return `${obj.employeeName} (${obj.employeeCode})`;
  if (obj.employeeName) return String(obj.employeeName);
  if (obj.employeeCode) return String(obj.employeeCode);
  if (obj.partnerName) return String(obj.partnerName);
  if (obj.marketplaceName) return String(obj.marketplaceName);
  if (obj.taxClassName) return String(obj.taxClassName);
  if (obj.templateName) return String(obj.templateName);
  if (obj.loopName) return String(obj.loopName);
  if (obj.attributeName) return String(obj.attributeName);
  if (obj.optionName) return String(obj.optionName);
  if (obj.clientName) return String(obj.clientName);
  if (obj.periodLabel) return String(obj.periodLabel);
  if (obj.displayName) return String(obj.displayName);
  if (obj.word) return String(obj.word);
  if (obj.value1) return obj.key1 ? `${obj.key1}: ${obj.value1}` : String(obj.value1);
  if (obj.key1) return String(obj.key1);
  if (obj.title) return String(obj.title);
  if (obj.label) return String(obj.label);
  if (obj.name) return String(obj.name);
  if (obj.code) return String(obj.code);
  if (obj.refNo) return String(obj.refNo);
  if (obj.username) return String(obj.username);
  if (obj.email) return String(obj.email);
  if (Array.isArray(obj.entries) && obj.entries.length > 0) return pickLabelFromObject(obj.entries);
  if (Array.isArray(obj.items) && obj.items.length > 0) return pickLabelFromObject(obj.items);

  // Dynamic fallback: pick any human-friendly identifier field ending in No/Sku/Name/Code/Title
  for (const [k, v] of Object.entries(obj)) {
    if (
      typeof v === "string" &&
      v.trim() &&
      v.trim().length <= 80 &&
      /(No|Sku|SKU|Name|Code|Title|Number)$/i.test(k) &&
      !SENSITIVE_KEY_RE.test(k) &&
      !/^createdBy|^updatedBy/i.test(k)
    ) {
      return v.trim();
    }
  }
  return null;
}

export function sanitizeForLog(obj, maxKeys = 20) {
  if (!obj || typeof obj !== "object") return null;
  if (Array.isArray(obj)) {
    return obj.length > 0 ? sanitizeForLog(obj[0], maxKeys) : null;
  }
  const out = {};
  let count = 0;
  for (const [key, val] of Object.entries(obj)) {
    if (IGNORED_DIFF_FIELDS.has(key)) continue;
    if (Array.isArray(val) || (val && typeof val === "object" && !(val instanceof Date) && typeof val.toNumber !== "function")) {
      continue;
    }
    if (SENSITIVE_KEY_RE.test(key)) {
      out[key] = "[REDACTED]";
    } else {
      out[key] = formatScalarValue(val);
    }
    count++;
    if (count >= maxKeys) break;
  }
  return Object.keys(out).length > 0 ? out : null;
}

function parseRightsList(val) {
  if (!val) return [];
  if (Array.isArray(val)) return val;
  if (typeof val === "string") {
    try {
      const parsed = JSON.parse(val);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
}

function formatPermissionFlags(entry) {
  if (!entry) return "None";
  const flags = [];
  if (entry.read) flags.push("Read");
  if (entry.create) flags.push("Create");
  if (entry.update) flags.push("Update");
  if (entry.delete) flags.push("Delete");
  return flags.length > 0 ? flags.join(", ") : "None";
}

function computePermissionAndConfigChanges(beforeRecord, candidateAfter, changes) {
  if (candidateAfter.rights !== undefined) {
    const beforeList = parseRightsList(beforeRecord.rights);
    const afterList = parseRightsList(candidateAfter.rights);

    const beforeMap = new Map();
    for (const r of beforeList) {
      if (r?.id) beforeMap.set(String(r.id), r);
    }
    const afterMap = new Map();
    for (const r of afterList) {
      if (r?.id) afterMap.set(String(r.id), r);
    }

    const allIds = new Set([...beforeMap.keys(), ...afterMap.keys()]);
    for (const id of allIds) {
      if (changes.length >= 15) break;
      const bEntry = beforeMap.get(id);
      const aEntry = afterMap.get(id);
      const bStr = formatPermissionFlags(bEntry);
      const aStr = formatPermissionFlags(aEntry);
      if (bStr !== aStr) {
        const modLabel = aEntry?.name || bEntry?.name || id;
        changes.push({
          field: `rights.${id}`,
          label: `Permission (${modLabel})`,
          before: bStr,
          after: aStr,
        });
      }
    }
  }

  for (const key of ["allowedPages", "companies", "departments", "enabledSections", "enabledRoutes"]) {
    if (changes.length >= 15) break;
    if (!Array.isArray(candidateAfter[key])) continue;
    const beforeArr = Array.isArray(beforeRecord[key]) ? beforeRecord[key].map(String) : [];
    const afterArr = candidateAfter[key].map(String);

    const beforeSet = new Set(beforeArr);
    const afterSet = new Set(afterArr);
    const added = afterArr.filter((x) => !beforeSet.has(x));
    const removed = beforeArr.filter((x) => !afterSet.has(x));

    if (added.length > 0 || removed.length > 0) {
      changes.push({
        field: key,
        label: formatFieldLabel(key),
        before: removed.length > 0
          ? `Removed: ${removed.slice(0, 4).join(", ")}${removed.length > 4 ? ` +${removed.length - 4}` : ""}`
          : `${beforeArr.length} selected`,
        after: added.length > 0
          ? `Added: ${added.slice(0, 4).join(", ")}${added.length > 4 ? ` +${added.length - 4}` : ""}`
          : `${afterArr.length} selected`,
      });
    }
  }

  if (
    candidateAfter.configurationData &&
    typeof candidateAfter.configurationData === "object" &&
    beforeRecord.configurationData &&
    typeof beforeRecord.configurationData === "object"
  ) {
    const bCfg = beforeRecord.configurationData;
    const aCfg = candidateAfter.configurationData;
    const allKeys = new Set([...Object.keys(bCfg), ...Object.keys(aCfg)]);
    for (const k of allKeys) {
      if (changes.length >= 15) break;
      if (!areValuesEqual(bCfg[k], aCfg[k])) {
        changes.push({
          field: `configurationData.${k}`,
          label: `Route/Option (${formatFieldLabel(k)})`,
          before: formatScalarValue(bCfg[k]),
          after: formatScalarValue(aCfg[k]),
        });
      }
    }
  }
}

function pickItemLabel(item, index) {
  return (
    item?.sku ||
    item?.variantSku ||
    item?.materialName ||
    item?.productName ||
    item?.particular ||
    item?.attributeName ||
    item?.size ||
    item?.takaNo ||
    item?.lotNo ||
    item?.name ||
    item?.label ||
    `Row #${index + 1}`
  );
}

function pickItemQty(item) {
  const q =
    item?.issueQty ??
    item?.returnQty ??
    item?.receivedQty ??
    item?.targetQty ??
    item?.cuttingQty ??
    item?.quantity ??
    item?.qty ??
    item?.orderQty;
  return q !== undefined && q !== null ? q : "-";
}

function computeArrayChanges(arrayKey, beforeArr, afterArr, changes) {
  if (!Array.isArray(beforeArr) || !Array.isArray(afterArr)) return;

  if (beforeArr.length !== afterArr.length) {
    changes.push({
      field: arrayKey,
      label: `${formatFieldLabel(arrayKey)} Count`,
      before: `${beforeArr.length} row(s)`,
      after: `${afterArr.length} row(s)`,
    });
  }

  const maxLen = Math.max(beforeArr.length, afterArr.length);
  for (let i = 0; i < maxLen; i++) {
    if (changes.length >= 15) break;
    const bItem = beforeArr[i];
    const aItem = afterArr[i];

    if (!bItem && aItem) {
      changes.push({
        field: `${arrayKey}[${i}]`,
        label: `Added ${pickItemLabel(aItem, i)}`,
        before: "-",
        after: `Qty: ${pickItemQty(aItem)}`,
      });
      continue;
    }
    if (bItem && !aItem) {
      changes.push({
        field: `${arrayKey}[${i}]`,
        label: `Removed ${pickItemLabel(bItem, i)}`,
        before: `Qty: ${pickItemQty(bItem)}`,
        after: "-",
      });
      continue;
    }

    const itemName = pickItemLabel(aItem, i);
    if (typeof aItem === "object" && typeof bItem === "object") {
      const itemKeys = Array.from(new Set([...Object.keys(bItem), ...Object.keys(aItem)]));
      for (const key of itemKeys) {
        if (changes.length >= 15) break;
        if (IGNORED_DIFF_FIELDS.has(key) || SENSITIVE_KEY_RE.test(key)) continue;
        if (aItem[key] === undefined && bItem[key] === undefined) continue;
        if (aItem[key] === undefined) continue;
        if (
          Array.isArray(aItem[key]) ||
          (aItem[key] && typeof aItem[key] === "object" && !(aItem[key] instanceof Date) && typeof aItem[key].toNumber !== "function")
        ) {
          continue;
        }
        if (!areValuesEqual(bItem[key], aItem[key])) {
          changes.push({
            field: `${arrayKey}[${i}].${key}`,
            label: `${itemName} • ${formatFieldLabel(key)}`,
            before: formatScalarValue(bItem[key]),
            after: formatScalarValue(aItem[key]),
          });
        }
      }
    }
  }
}

export function computeFieldChanges(beforeRecord, reqBody, afterRecord) {
  const changes = [];
  const bodyObj =
    reqBody && typeof reqBody === "object" && !Array.isArray(reqBody) && Object.keys(reqBody).length > 0
      ? reqBody
      : null;
  const respObj = afterRecord && typeof afterRecord === "object" && !Array.isArray(afterRecord) ? afterRecord : null;
  const candidateAfter = bodyObj || respObj ? { ...(bodyObj || {}), ...(respObj || {}) } : null;

  if (!candidateAfter) return changes;

  if (!beforeRecord) {
    for (const [key, rawAfter] of Object.entries(candidateAfter)) {
      if (IGNORED_DIFF_FIELDS.has(key) || SENSITIVE_KEY_RE.test(key)) continue;
      if (
        Array.isArray(rawAfter) ||
        (rawAfter && typeof rawAfter === "object" && !(rawAfter instanceof Date) && typeof rawAfter.toNumber !== "function")
      ) {
        continue;
      }
      const afterVal = formatScalarValue(rawAfter);
      if (afterVal === "-") continue;
      changes.push({
        field: key,
        label: formatFieldLabel(key),
        before: "-",
        after: afterVal,
      });
      if (changes.length >= 15) break;
    }
    return changes;
  }

  computePermissionAndConfigChanges(beforeRecord, candidateAfter, changes);

  const specialArrayKeys = new Set([
    "allowedPages",
    "companies",
    "departments",
    "enabledSections",
    "enabledRoutes",
    "rights",
    "configurationData",
  ]);

  for (const [key, rawAfter] of Object.entries(candidateAfter)) {
    if (specialArrayKeys.has(key)) continue;
    if (IGNORED_DIFF_FIELDS.has(key) || SENSITIVE_KEY_RE.test(key)) continue;
    if (
      Array.isArray(rawAfter) ||
      (rawAfter && typeof rawAfter === "object" && !(rawAfter instanceof Date) && typeof rawAfter.toNumber !== "function")
    ) {
      continue;
    }
    if (!Object.prototype.hasOwnProperty.call(beforeRecord, key)) continue;

    const rawBefore = beforeRecord[key];
    if (!areValuesEqual(rawBefore, rawAfter)) {
      changes.push({
        field: key,
        label: formatFieldLabel(key),
        before: formatScalarValue(rawBefore),
        after: formatScalarValue(rawAfter),
      });
    }
    if (changes.length >= 15) break;
  }

  for (const [key, rawAfter] of Object.entries(candidateAfter)) {
    if (changes.length >= 15) break;
    if (specialArrayKeys.has(key)) continue;
    if (Array.isArray(beforeRecord[key]) && Array.isArray(rawAfter)) {
      computeArrayChanges(key, beforeRecord[key], rawAfter, changes);
    }
  }

  return changes;
}
