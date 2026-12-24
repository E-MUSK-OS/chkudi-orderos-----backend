import test from "node:test";
import assert from "node:assert/strict";
import { colorRename } from "../src/utils/colorRename.js";

test("assigning a swatch to White keeps the product name", () => {
  assert.deepEqual(colorRename("White", "White", "#FFFFFF", "White"), []);
  assert.deepEqual(colorRename("White", "#FFFFFF", "#FAFAFA", "White"), []);
});

test("renaming a color handles both names and legacy hex attributes", () => {
  assert.deepEqual(colorRename("#FFFFFF", "White", "#FAFAFA", "Snow"), [
    ["White", "Snow"], ["#FFFFFF", "Snow"],
  ]);
  assert.deepEqual(colorRename("#FFFFFF", "White", "#FFFFFF", "White"), [
    ["#FFFFFF", "White"],
  ]);
});

test("a missing name never replaces an attribute with hex", () => {
  assert.deepEqual(colorRename("White", "White", "#FFFFFF", "#FFFFFF"), []);
  assert.deepEqual(colorRename("#FFFFFF", "White", "", ""), []);
});
