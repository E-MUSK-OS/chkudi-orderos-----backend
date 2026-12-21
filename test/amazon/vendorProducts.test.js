import test from "node:test";
import assert from "node:assert/strict";
import { discoverCodes, fetchImportBatch, findLiveMatches, mapListing, importPage } from "../../src/modules/amazon/products/vendorListings.js";
import { saveVendorPage } from "../../src/modules/amazon/products/saveVendorPage.js";

const india = "A21TJRUUN4KGV";
const listing = {
  sku: "SKU-1",
  summaries: [{ marketplaceId: india, itemName: "Blue Shirt", productType: "SHIRT", asin: "B000123456" }],
  attributes: {
    brand: [{ value: "Example" }], color: [{ value: "Blue" }], size: [{ value: "XL" }],
    list_price: [{ currency: "INR", value: 799, marketplace_id: india }],
  },
};
const request = { code: "V001", start: 0, end: 9999 };

test("use the Indian model name instead of a long title, with a master SKU fallback", () => {
  const child = { ...listing, sku: "T-Blouse-5007-Pink-L" };
  const attributes = { ...listing.attributes, model_name: [
    { marketplace_id: "other", value: "Foreign model" },
    { marketplace_id: india, value: "T-Blouse-Pink-L" },
  ] };
  assert.equal(mapListing({ ...child, attributes }).productName, "T-Blouse");
  assert.equal(mapListing(child).productName, "T-Blouse-5007");
  assert.equal(mapListing({ ...listing, attributes: { model_name: [{ value: "Classic Shirt" }] } }).productName, "Classic Shirt");
});

test("India listings map to product fields without assuming a stock quantity or cost", () => {
  const product = mapListing(listing);
  assert.equal(product.masterSku, "SKU-1");
  assert.equal(product.asin, "B000123456");
  assert.equal(product.mrp, "799");
  assert.equal(product.isActive, true);
  assert.deepEqual(product.colors, ["Blue"]);
  assert.equal(product.sizeList, "XL");
  assert.equal(product.openingStock, 0);
  assert.equal(product.brand, "Example");
});

test("incomplete listings stay inactive and never use foreign prices", () => {
  const product = mapListing({ ...listing, attributes: { list_price: [{ currency: "USD", value: 9 }] } });
  assert.equal(product.mrp, null);
  assert.equal(product.isActive, false);
  assert.equal(mapListing({ sku: " " }), null);
});

test("group ID never reaches Listings and ordering codes come from paginated POs", async () => {
  await assert.rejects(importPage({ ...request, code: "amzn1.vg.123" }, assert.fail), /ordering vendor code/);
  const order = partyId => ({ orderDetails: { sellingParty: { partyId } } });
  const codes = await discoverCodes(async (path, params) => {
    assert.equal(path, "/vendor/orders/v1/purchaseOrders");
    assert.equal(params.includeDetails, true);
    return { payload: params.nextToken ? { orders: [order("ABC12"), order("xyz12")] }
      : { orders: [order("ABC12"), order("amzn1.vg.123")], pagination: { nextToken: "next" } } };
  });
  assert.deepEqual(codes, ["ABC12", "XYZ12"]);
  assert.deepEqual(await discoverCodes(async () => ({ payload: {} })), []);
});

test("page uses vendor path and cursor, counts duplicates and isolates invalid rows", async () => {
  const page = await importPage({ ...request, pageToken: "p2" }, async (path, params) => {
    assert.equal(path, "/listings/2021-08-01/items/V001");
    assert.equal(params.marketplaceIds, india);
    assert.equal(params.pageToken, "p2");
    return { items: [listing, null, listing, { sku: "OTHER" }], pagination: { nextToken: "p3" } };
  });
  const { products, ...summary } = page;
  assert.deepEqual(summary, { failed: 1, next: "p3", limited: false });
  const saved = [];
  const db = {
    $transaction: fn => fn(db),
    product: {
      findMany: async ({ where }) => {
        assert.equal(where.userId, "owner");
        return saved;
      },
      count: async () => saved.length,
      createManyAndReturn: async ({ data }) => {
        assert.equal(data.length, 2);
        assert.equal(data[0].marketplace, "Amazon");
        assert.equal(data[0].userId, "owner");
        saved.push(...data.map((p, id) => ({ ...p, id, variants: [] })));
        return saved;
      },
    },
    productVariant: { createManyAndReturn: async ({ data }) => data.map(p => ({ ...p, id: p.productId })) },
    productAttribute: { createManyAndReturn: async ({ data }) => data.map((a, id) => ({ ...a, id })) },
    productVariantAttribute: { createMany: async ({ data }) => assert.equal(data.length, 2) },
    warehouse: { findMany: async () => [{ id: "w" }] },
    productInventory: { createMany: async ({ data }) => assert.equal(data.length, 2) },
    asinImport: { findMany: async () => [{ asin: "B000123456" }], createMany: assert.fail },
  };
  assert.deepEqual(await saveVendorPage("owner", products, db), { added: 2, existing: 1, inactive: 1, masters: 2, variants: 2, conflicts: 0 });
  assert.deepEqual(await saveVendorPage("owner", products, db), { added: 0, existing: 3, inactive: 0, masters: 0, variants: 0, conflicts: 0 });
});

test("large searches split before writes and invalid responses fail visibly", async () => {
  const page = await importPage(request, async () => ({ items: [listing], numberOfResults: 1200 }));
  assert.deepEqual(page, { split: 4999 });
  await assert.rejects(importPage(request, async () => ({})), /Invalid listings/);
});

test("unverified workspace accounts cannot discover or import Vendor listings, while verified staff pass auth", async () => {
  const { vendorSources, importVendorProducts } = await import("../../src/controllers/vendorProduct.controller.js");
  const unverifiedReq = { actualUserId: "staff", user: { id: "owner", isVerified: false } };
  const res = {
    set() { return this; },
    status(code) { this.code = code; return this; },
    json(value) { this.body = value; },
  };
  await vendorSources(unverifiedReq, res, assert.fail);
  assert.deepEqual(res.body, { sources: [] });
  await importVendorProducts(unverifiedReq, res, assert.fail);
  assert.equal(res.code, 403);
  await importVendorProducts({ actualUserId: "staff", user: { id: "owner", isVerified: true }, body: { ...request, accountId: "a", code: ".." } }, res, assert.fail);
  assert.equal(res.code, 400);
});

test("Amazon variation hierarchy overrides SKU inference and handles missing parent metadata", () => {
  const child = mapListing({ ...listing, sku: "Shirt-5182-Aqua-XL",
    relationships: [{ marketplaceId: india, relationships: [{ type: "VARIATION", parentSkus: ["PARENT-99"] }] }] });
  assert.equal(child.masterSku, "PARENT-99");
  assert.equal(child.sku, "Shirt-5182-Aqua-XL");
  assert.equal(mapListing({ ...listing, sku: "T-Print-midi-XL" }).masterSku, "T-Print-midi");
  const pants = mapListing({ ...listing, sku: "Men-Jeans-5158-Dark Wash-30",
    attributes: { color: [{ value: "Dark Wash" }] } });
  assert.equal(pants.masterSku, "Men-Jeans-5158");
  assert.equal(pants.sizeList, "30");
  assert.equal(mapListing({ ...listing, sku: "COMBO-5058-NVY-NVY-32" }).masterSku, "COMBO-5058");
});

test("parent and real children across pages stay under one master with individual ASINs, dimensions and stock", async () => {
  const masters = [], attrs = [], values = [], links = [], stock = [];
  const db = {
    $transaction: fn => fn(db),
    product: {
      findMany: async () => masters, count: async () => masters.length,
      createManyAndReturn: async ({ data }) => {
        for (const row of data) masters.push({ ...row, id: masters.length+1, attributes: attrs, variants: [] });
        return masters;
      },
      update: async ({ data }) => Object.assign(masters[0], data),
    },
    productAttribute: { createManyAndReturn: async ({ data }) => data.map(a => {
      const row = { ...a, id: attrs.length+1 };
      attrs.push(row);
      return row;
    }) },
    productVariant: { createManyAndReturn: async ({ data }) => data.map(v => {
      const row = { ...v, id: masters[0].variants.length+1 };
      masters[0].variants.push(row);
      return row;
    }).reverse() },
    productVariantAttribute: { createMany: async ({ data }) => values.push(...data) },
    asinImport: { findMany: async () => links, createMany: async ({ data }) => links.push(...data) },
    warehouse: { findMany: async () => [{ id: "warehouse" }] },
    productInventory: { createMany: async ({ data }) => stock.push(...data) },
  };
  const parent = mapListing({ ...listing, sku: "Shirt-5182", attributes: { parentage_level: [{value:"parent"}] } });
  const child = (color, size, asin) => mapListing({ ...listing, sku: "Shirt-5182-" + color + "-" + size,
    summaries: [{ ...listing.summaries[0], asin }], attributes: {
      color: [{value:color}], target_gender: [{value:"male"}], list_price: listing.attributes.list_price,
      model_name: [{ value: "Everyday Shirt" }],
      child_parent_sku_relationship: [{parent_sku:parent.sku}],
    } });
  const a = child("Aqua", "M", "B000000001"), b = child("Red", "XL", "B000000002");
  const c = child("Green", "S", "B000000003");
  const save = rows => saveVendorPage("owner", rows, db);
  assert.equal((await save([parent])).variants, 0);
  assert.equal(masters[0].productName, parent.sku);
  assert.equal((await save([a,b])).variants, 2);
  assert.equal(masters[0].productName, "Everyday Shirt");
  masters[0].productName = "Manually edited name";
  assert.equal((await save([c])).masters, 0);
  assert.equal(masters[0].productName, "Manually edited name");
  assert.equal((await save([parent,a,b,c])).existing, 4);
  assert.equal(masters.length, 1);
  assert.equal(masters[0].asin, parent.asin);
  assert.equal(masters[0].variants.length, 3);
  assert.deepEqual(masters[0].colors, ["Aqua", "Red", "Green"]);
  assert.equal(masters[0].sizeList, "M, XL, S");
  assert.equal(stock.length, 3);
  assert.deepEqual(attrs.map(a => a.attributeName), ["Gender","Colour","Size"]);
  assert.deepEqual(values.filter(v => v.productVariantId === 1).map(v => v.attributeValue), ["Men","Aqua","M"]);
  assert.deepEqual(links.map(l => [l.sku,l.asin]), [a,b,c].map(p => [p.sku,p.asin]));
});

test("selective import filters every page by exact normalized Master SKU before persistence", async () => {
  const parent = { ...listing, sku: "Style-5182", attributes: { parentage_level: [{value:"parent"}] } };
  const child = { ...listing, sku: "Style-5182-Blue-XL" };
  const unrelated = { ...listing, sku: "Style-51820-Blue-XL" };
  const skus = ["Style-5182", "Other"];
  const lookup = await importPage({ ...request, selection: { mode: "lookup", skus } }, async (_, params) => {
    assert.equal(params.identifiers, "Style-5182,Other");
    assert.equal(params.identifiersType, "SKU");
    assert.equal(params.variationParentSku, undefined);
    return { items: [parent, unrelated] };
  });
  assert.deepEqual(lookup.parents, ["Style-5182"]);
  const children = await importPage({ ...request, selection: { mode: "children", skus: lookup.parents } }, async (_, params) => {
    assert.equal(params.variationParentSku, "Style-5182");
    assert.equal(params.identifiers, undefined);
    return { items: [child, unrelated] };
  });
  assert.deepEqual(children.products.map(p => p.sku), [child.sku]);
});

test("a live search returns only matching SKUs and no product writes", async () => {
  const matches = ["Button-Pant-5192", "Shirt-5192", "Style-5182"];
  const items = [...matches, "Style-15192", "Style-51920", "Other"].map(sku => ({
    ...listing, sku, attributes: { parentage_level: [{ value: "parent" }] },
  }));
  const page = await importPage({ ...request, selection: { mode: "find", skus: ["5192", "style-5182"] } },
    async () => ({ items, pagination: { nextToken: "next" } }));
  assert.equal(page.products, undefined);
  assert.equal(page.checked, 6);
  assert.equal(page.next, "next");
  assert.deepEqual(page.candidates.map(c => c.masterSku), matches);
});

test("direct import rechecks current family for each requested variant", async () => {
  const sku = "Shirt-5182-Blue-XL";
  const selection = { mode: "items", skus: ["Shirt-5182"], identifiers: [sku, "Other"] };
  const result = await importPage({ ...request, selection }, async (_, params) => {
    assert.equal(params.identifiersType, "SKU");
    assert.equal(params.identifiers, sku + ",Other");
    return { items: [{ ...listing, sku }, { ...listing, sku: "Other" }] };
  });
  assert.deepEqual(result.products.map(p => p.sku), [sku]);
});

test("live search follows Amazon pagination without persisting unrelated rows", async () => {
  const query = { ...request, selection: { mode: "find", skus: ["5192"] } };
  const result = await findLiveMatches(query, async (_, params) => params.pageToken
    ? { items: [{ ...listing, sku: "Button-Pant-5192-Blue-XL" }] }
    : { items: [listing], pagination: { nextToken: "more" } });
  assert.equal(result.checked, 2);
  assert.equal(result.next, null);
  assert.deepEqual(result.candidates.map(c => c.masterSku), ["Button-Pant-5192"]);
  await assert.rejects(findLiveMatches(query, async () => ({
    items: [], pagination: { nextToken: "loop" },
  })), /Repeated/);
});

test("two exact SKUs return parents and children in one batch with no catalog scan", async () => {
  const skus = ["Shirt-5182", "Pant-5192"];
  const calls = [];
  const result = await fetchImportBatch({ ...request, selection: { mode: "lookup", skus } }, async (_, params) => {
    calls.push(params);
    if (params.identifiers) return { items: skus.map(sku => ({
      ...listing, sku, attributes: { parentage_level: [{value:"parent"}] },
    })) };
    const master = params.variationParentSku;
    assert.ok(skus.includes(master));
    return { items: [{ ...listing, sku: master + "-Blue-" + (params.pageToken ? "L" : "XL") }],
      pagination: !params.pageToken && master === skus[0] ? { nextToken: "next" } : {} };
  });
  assert.equal(calls.length, 4);
  assert.equal(result.products.length, 5);
  assert.deepEqual(result.parents, []);
  assert.deepEqual(result.continuations, []);
  assert.deepEqual(result.matched, skus);
});

test("large families resume from the first unread child page", async () => {
  const sku = "Shirt-5182";
  const read = async (_, params) => {
    if (params.identifiers) return { items: [] };
    assert.equal(params.variationParentSku, sku);
    const i = Number(params.pageToken ?? 0);
    return { items: [{ ...listing, sku: sku + "-Blue-" + (30+i) }],
      pagination: i < 4 ? { nextToken: String(i+1) } : {} };
  };
  const first = await fetchImportBatch({ ...request, selection: { mode: "lookup", skus: [sku] } }, read);
  assert.deepEqual(first.continuations, [{ sku, token: "3" }]);
  const last = await fetchImportBatch({ ...request, selection: { mode: "children", skus: [sku] },
    pageToken: first.continuations[0].token }, read);
  assert.equal(last.next, null);
  assert.equal(new Set([...first.products, ...last.products].map(p => p.sku)).size, 5);
});
test("empty or malformed selections cannot start a full import", async () => {
  await assert.rejects(importPage({ ...request, selection: { mode: "scan", skus: ["ABC"] } }, assert.fail),
    /targeted SKU lookup/);
  const { importVendorProducts } = await import("../../src/controllers/vendorProduct.controller.js");
  for (const selection of [{mode:"refresh"}, {mode:"status"}, {mode:"lookup", skus:[]}, {mode:"find", skus:["  "]}, {mode:"children", skus:["a","b"]}]) {
    const req = { actualUserId: "owner", user: { id:"owner", isVerified:true },
      body: { ...request, accountId:"a", selection } };
    const res = { status(code) { this.code = code; return this; }, json() {} };
    await importVendorProducts(req,res,assert.fail);
    assert.equal(res.code,400);
  }
});

test("category-wise HSN code fills automatically from defaults, catalog, and dictionary", async () => {
  assert.equal(mapListing(listing).hsnCode, "6205");
  const saree = mapListing({
    ...listing,
    sku: "SAREE-1",
    summaries: [{ marketplaceId: india, itemName: "Silk Saree", productType: "SAREE", asin: "B000999999" }],
  });
  assert.equal(saree.hsnCode, "5407");

  const uncategorized = mapListing({
    ...listing,
    sku: "MISC-1",
    summaries: [{ marketplaceId: india, itemName: "Custom Item", productType: "", asin: "B000888888" }],
  });
  assert.equal(uncategorized.hsnCode, null);

  const createdRows = [];
  const db = {
    $transaction: fn => fn(db),
    dictionaryEntry: {
      findMany: async () => [{ key1: "SHIRT", value1: "62052000" }],
    },
    product: {
      findMany: async ({ where }) => {
        if (where.hsnCode) return [{ category: "KURTA", hsnCode: "62044290" }];
        return [];
      },
      count: async () => 0,
      createManyAndReturn: async ({ data }) => {
        createdRows.push(...data);
        return data.map((p, id) => ({ ...p, id, variants: [] }));
      },
    },
    productVariant: { createManyAndReturn: async ({ data }) => data.map(p => ({ ...p, id: p.productId })) },
    productAttribute: { createManyAndReturn: async ({ data }) => data.map((a, id) => ({ ...a, id })) },
    productVariantAttribute: { createMany: async () => {} },
    warehouse: { findMany: async () => [{ id: "w" }] },
    productInventory: { createMany: async () => {} },
    asinImport: { findMany: async () => [], createMany: async () => {} },
  };

  const shirt = mapListing(listing);
  const kurta = mapListing({
    ...listing,
    sku: "KURTA-1",
    summaries: [{ marketplaceId: india, itemName: "Cotton Kurta", productType: "KURTA", asin: "B000777777" }],
  });

  await saveVendorPage("owner", [shirt, kurta], db);
  assert.equal(createdRows.find(r => r.masterSku === "SKU-1")?.hsnCode, "62052000");
  assert.equal(createdRows.find(r => r.masterSku === "KURTA-1")?.hsnCode, "62044290");
});
