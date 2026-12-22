import test from "node:test";
import assert from "node:assert/strict";
import { updateProduct } from "../src/repositories/product.repository.js";

const attrs = [{ id: "c", attributeName: "Colour" }, { id: "s", attributeName: "Size" }];

async function edit(colors, sizeList) {
  const product = { id: "p", masterSku: "P-1", colors: ["Black", "Black-Brown"], sizeList: "L,XL" };
  let variants = product.colors.flatMap(color => ["L", "XL"].map(size => {
    const sku = `P-1-${color}-${size}`;
    return {
      id: sku, variantSku: sku,
      attributes: color === "Black-Brown" ? [] : attrs.map((a, i) => ({
        productAttribute: a, productAttributeId: a.id, attributeValue: [color, size][i],
      })),
    };
  }));
  const tx = {
    product: {
      findUniqueOrThrow: async () => structuredClone({ ...product, variants }),
      update: async () => Object.assign(product, { colors, sizeList }),
      findUnique: async () => ({ ...product, variants }),
    },
    productAttribute: { findMany: async () => attrs, updateMany: async () => {} },
    productVariantAttribute: { create: async () => {}, createMany: async () => {} },
    orderItem: { updateMany: async () => {} },
    productVariant: {
      findMany: async () => variants,
      deleteMany: async ({ where }) => {
        assert.equal(where.productId, product.id);
        variants = variants.filter(v => !where.id.in.includes(v.id));
      },
      create: async ({ data }) => {
        const row = { ...data, id: "new" };
        variants.push(row);
        return row;
      },
    },
  };
  const result = await updateProduct(product.id, {
    colors, sizeList,
    attributes: attrs.map((a, i) => ({ ...a, attributeValue: [colors.join(","), sizeList][i] })),
  }, { $transaction: callback => callback(tx) });
  return result.variants.map(v => [v.variantSku, v.id]);
}

test("removing Black preserves Black-Brown including its original ID", async () => {
  assert.deepEqual(await edit(["Black-Brown"], "L,XL"), [
    ["P-1-Black-Brown-L", "P-1-Black-Brown-L"],
    ["P-1-Black-Brown-XL", "P-1-Black-Brown-XL"],
  ]);
});

test("removing a compound color and replacing L leaves XL untouched", async () => {
  assert.deepEqual(await edit(["Black"], "XL,M"), [
    ["P-1-Black-XL", "P-1-Black-XL"], ["P-1-Black-M", "new"],
  ]);
});

test("clearing colors creates size-only SKUs", async () => {
  assert.deepEqual(await edit([], "L,XL"), [["P-1-L", "new"], ["P-1-XL", "new"]]);
});

test("clearing both options removes variants even with no target combinations", async () => {
  assert.deepEqual(await edit([], ""), []);
});
