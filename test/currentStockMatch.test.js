import test from "node:test";
import assert from "node:assert/strict";
import { matchCurrentStockRows } from "../src/utils/currentStockMatch.js";

const product = {
  masterSku: "Pair", asin: "SHARED",
  variants: [
    { id: "a", variantSku: "Pair-burgundy-S", asin: "FIRST" },
    { id: "b", variantSku: "Pair-green-XL", asin: "SHARED" },
    { id: "c", variantSku: "Pair-green-XXL", asin: "LAST" },
  ],
};
const row = (sku, asin, qty) => ({
  "Product Master SKU": "Pair", "Variant SKU": sku, ASIN: asin, "Current Stock": qty, Stock: 0,
});
const match = (rows, marketplace = false) => matchCurrentStockRows([product], rows, marketplace);

test("a shared parent ASIN updates only its own variant in either row order", () => {
  const rows = [
    row(" Pair-Burgundy-S ", "FIRST", 127),
    row("Pair-green-XL", "SHARED", 41),
    row("Pair-green-XXL", "LAST", 59),
  ];
  for (const input of [rows, [...rows].reverse()]) {
    assert.deepEqual(Object.fromEntries(match(input).updatesByVariantId), { a: 127, b: 41, c: 59 });
  }
});

test("a missing SKU uses the variant ASIN without writing to siblings", () => {
  assert.deepEqual([...match([row("", "SHARED", 0)]).updatesByVariantId], [["b", 0]]);
  const market = [{ MarketplaceASIN: "SHARED", MarketplaceReservedCurrentStock: 41 }];
  assert.deepEqual([...match(market, true).updatesByVariantId], [["b", 41]]);
});

test("variant ASIN takes precedence over a conflicting SKU", () => {
  const result = match([row("Pair-burgundy-S", " shared ", 41)]);
  assert.deepEqual([...result.updatesByVariantId], [["b", 41]]);
});

test("unknown, blank, parent-only and multiple ASINs never fall back to SKU", () => {
  const result = matchCurrentStockRows([{ ...product, asin: "PARENT" }],
    ["missing", "", "PARENT", "FIRST,LAST"].map(code => row("Pair-green-XL", code, 8)), false);
  assert.deepEqual(result.unmatchedAsins, ["MISSING", "PARENT"]);
  assert.equal(result.missingAsinCount, 1);
  assert.equal(result.skippedMultiAsinCount, 1);
  assert.equal(result.updatesByVariantId.size, 0);
});

test("ambiguous identifiers and conflicting quantities fail before any writes", () => {
  assert.throws(() => matchCurrentStockRows([product, { variants: [{ id: "d", asin: "first" }] }],
    [row("Pair-burgundy-S", "FIRST", 1)], false), /multiple variants/);
  assert.throws(() => match([row("Pair-green-XL", "SHARED", 1),
    row("Pair-green-XL", "SHARED", 2)]), /Conflicting quantities/);
});
