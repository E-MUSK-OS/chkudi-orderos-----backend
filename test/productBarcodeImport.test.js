import test from "node:test";
import assert from "node:assert/strict";
import { barcodeUpdates, applyBarcodeUpdates } from "../src/services/productBarcodeImport.js";

const variants = new Map([
  ["h-s", { id: "small", variantSku: "H-S" }],
  ["h-m", { id: "medium", variantSku: "H-M" }],
]);

test("a single master row applies to all its variants and a blank leaves another product alone", async () => {
  const rows = [["Master SKU", "Generate Barcode"], ["H", "Yes"], ["Other", ""]];
  const products = new Map([["h", { id: "parent" }], ["other", { id: "other" }]]);
  const updates = barcodeUpdates(rows, 1, 0, 1, products, new Set(), "Master SKU");
  const writes = [];
  const updateMany = async args => writes.push(args);
  const tx = {
    product: { findMany: async () => [{ asin: "P" }], updateMany },
    productVariant: { findMany: async () => [{ asin: "S" }, { asin: "M" }], updateMany },
    asinImport: { updateMany },
  };
  await applyBarcodeUpdates({ $transaction: fn => fn(tx) }, "account", updates, "product");
  assert.deepEqual(writes[0].where, { userId: "account", id: { in: ["parent"] } });
  assert.deepEqual(writes[1].where, { product: { userId: "account" }, productId: { in: ["parent"] } });
  assert.deepEqual(writes[2].where.asin.in, ["P", "S", "M"]);
  assert.ok(writes.every(write => write.data.generateBarcode === "Yes"));
});
const parse = (rows, column = 1, ambiguous = new Set()) =>
  barcodeUpdates([["Variant SKU", "Generate Barcode"], ...rows], 1, 0, column, variants, ambiguous);

test("barcode import accepts Yes/No and skips blank and absent values", () => {
  assert.deepEqual([...parse([["H-S", " yes "], ["H-M", "NO"]])], [["small", "Yes"], ["medium", "No"]]);
  assert.equal(parse([["H-S", " "]]).size, 0);
  assert.equal(parse([["H-S", "No"]], -1).size, 0);
});

test("reject invalid, missing, ambiguous or conflicting rows before writes", () => {
  assert.throws(() => parse([["H-S", "Yes"], ["H-M", "maybe"]]), /Row 3/);
  assert.throws(() => parse([["missing", "Yes"]]), /unique existing/);
  assert.throws(() => parse([["H-S", "Yes"]], 1, new Set(["h-s"])), /unique existing/);
  assert.throws(() => parse([["H-S", "Yes"], ["H-S", "No"]]), /conflicting/);
});

test("only selected variants and their account's marketplace mappings are updated", async () => {
  const writes = {};
  const model = key => ({ updateMany: async args => { writes[key] = args; } });
  const tx = {
    productVariant: {
      ...model("variant"),
      findMany: async () => [{ productId: "h", asin: "A", myntraSku: "M" }],
    },
    asinImport: model("amazon"), myntraImport: model("myntra"), product: model("parent"),
  };
  await applyBarcodeUpdates({ $transaction: fn => fn(tx) }, "account", parse([["H-S", "Yes"], ["H-M", ""]]));
  assert.deepEqual(writes.variant.where, { id: { in: ["small"] }, product: { userId: "account" } });
  assert.deepEqual(writes.amazon.where.asin.in, ["A"]);
  assert.deepEqual(writes.myntra.where.myntraSku.in, ["M"]);
  assert.deepEqual(writes.parent.where.variants.every, { generateBarcode: "Yes" });
  for (const write of [writes.amazon, writes.myntra, writes.parent]) {
    assert.equal(write.where.userId, "account");
    assert.equal(write.data.generateBarcode, "Yes");
  }
});
