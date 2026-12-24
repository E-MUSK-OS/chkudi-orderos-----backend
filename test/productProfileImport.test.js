import test from "node:test";
import assert from "node:assert/strict";
import * as xlsx from "xlsx";
import { prepareCreateRows, readProductProfile } from "../src/utils/productProfileImport.js";

function workbook(products, variants) {
  const book = xlsx.utils.book_new();
  xlsx.utils.book_append_sheet(book, xlsx.utils.aoa_to_sheet([
    ["Master SKU", "Product Name"], ...products,
  ]), "Products");
  xlsx.utils.book_append_sheet(book, xlsx.utils.aoa_to_sheet([
    ["Master SKU", "Variant SKU", "ASIN", "Myntra SKU", "FSN Code"], ...variants,
  ]), "Variants");
  return book;
}

test("profile joins on master even with identical names and shared child SKU", () => {
  const book = workbook([["A", "Pair"], ["B", "Pair"], ["C", "Pair"]], [
    ["B", "S", "", "MY1"], ["A", "S", "AS1"], ["A", "M", "", "", "F1"],
  ]);
  const { parents, rows } = readProductProfile(book);
  assert.equal(parents.size, 3);
  const ids = ["Master SKU", "Variant SKU", "ASIN", "Myntra SKU", "FSN Code"].map(h => rows[0].indexOf(h));
  assert.deepEqual(rows.slice(1).map(r => ids.map(i => r[i])), [
    ["B", "S", "", "MY1", ""], ["A", "S", "AS1", "", ""],
    ["A", "M", "", "", "F1"], ["C", "", "", "", ""],
  ]);
});

test("a child cannot be attached by name to an unrelated parent", () => {
  assert.throws(() => readProductProfile(workbook([["X", "Pair"]], [["Y", "S"]])), /Unknown Master/);
});

test("flat create supports each marketplace ID without a SKU column", () => {
  const rows = [["ASIN", "Myntra SKU", "FSN"], ["A", "", ""], ["", "M", ""], ["", "", "F"]];
  const cols = prepareCreateRows(rows, 0, { master: -1, variant: -1, channels: [0, 1, 2] });
  assert.deepEqual(rows.slice(1).map(r => [r[cols.master], r[cols.variant]]), [["A", "A"], ["M", "M"], ["F", "F"]]);
});

test("a different channel identifier can distinguish children of the same master", () => {
  const rows = [["Master SKU", "Variant SKU", "ASIN", "Myntra SKU", "FSN"],
    ["A", "S", "old", "M1"], ["A", "S", "old", "M2"], ["B", "S", "new"]];
  prepareCreateRows(rows, 0, { master: 0, variant: 1, channels: [2, 3, 4] }, [
    { product: { masterSku: "B" }, variantSku: "S", asin: "another" },
  ]);
  assert.deepEqual(rows.slice(1).map(r => r[1]), ["S", "M2", "new"]);
});
