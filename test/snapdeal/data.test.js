import { syncOrders } from "../../src/modules/snapdeal/orderSync.js";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import { PrismaClient } from "@prisma/client";
import { randomBytes } from "node:crypto";
import { config, encrypt } from "../../src/modules/snapdeal/client.js";
import { settings, syncSeller } from "../../src/modules/snapdeal/settings.js";
import { amount, withSnapdealData } from "../../src/modules/snapdeal/data.js";

const root = fileURLToPath(new URL("../../", import.meta.url));
const migration = readFileSync(
  root + "prisma/migrations/20261230150000_snapdeal_sync_data/migration.sql",
  "utf8",
);

const phase4 = readFileSync(root + "prisma/migrations/20261230170000_snapdeal_orders/migration.sql","utf8");

// Reconstruct the shared schema without objects introduced by this migration.
// No database URL is used by migrate diff or by the in-memory SQL fixture.
function sharedSchema() {
  const ddl = execFileSync(
    process.execPath,
    [
      "node_modules/prisma/build/index.js",
      "migrate",
      "diff",
      "--from-empty",
      "--to-schema-datamodel",
      "prisma/schema.prisma",
      "--script",
    ],
    { cwd: root, encoding: "utf8", maxBuffer: 5_000_000 },
  );
  const introduced = [...(migration + phase4).matchAll(/CREATE (?:UNIQUE )?(?:TABLE|TYPE|INDEX) "([^"]+)"/g)].map(
    (match) => '"' + match[1] + '"',
  );
  return ddl
    .split(";")
    .filter((sql) => !introduced.some((name) => sql.includes(name)))
    .join(";");
}

const fixtures = `
  INSERT INTO "Marketplace" ("id","marketplaceCode","marketplaceName","updatedAt")
    VALUES ('sd','SNAPDEAL','Snapdeal',now()), ('am','AMAZON','Amazon',now());
  INSERT INTO "User" ("id","email","username","password","fullName","updatedAt")
    SELECT n,n,n,'fixture',n,now() FROM unnest(ARRAY['a','b']) n;
  INSERT INTO "MarketplaceAccount" ("id","userId","marketplaceId","sellerCode","sellerName","connectionStatus","updatedAt")
    SELECT "id","id",'sd','code',"id",'CONNECTED',now() FROM "User";
  INSERT INTO "MarketplaceAccount" ("id","userId","marketplaceId","sellerCode","sellerName","connectionStatus","updatedAt")
    VALUES ('other','a','sd','other','other','CONNECTED',now()), ('amazon','a','am','code','Amazon','CONNECTED',now());
  INSERT INTO "SnapdealConnection" ("id","workspaceId","userId","marketplaceAccountId","environment","identity","company","encrypted","status","verifiedAt","checkedAt")
    SELECT "id","userId","userId","id",'sandbox',"id",'company','fixture','verified',now(),now()
    FROM "MarketplaceAccount" WHERE "marketplaceId"='sd';
  INSERT INTO "Order" ("id","orderNumber","userId","marketplaceAccountId","customerName","updatedAt")
    SELECT "id","id","userId","id",'fixture',now() FROM "MarketplaceAccount";
  INSERT INTO "OrderItem" ("id","orderId","productName","sku","updatedAt")
    SELECT "id","id",'test','sku',now() FROM "Order";
  INSERT INTO "Product" ("id","userId","productName","masterSku","category","updatedAt")
    SELECT "id","id",'test','sku','test',now() FROM "User";
  INSERT INTO "ProductVariant" ("id","userId","productId","variantSku","updatedAt")
    SELECT "id","id","id",'sku',now() FROM "User";
  INSERT INTO "Warehouse" ("id","userId","warehouseCode","warehouseName","updatedAt")
    SELECT "id","id",'code','test',now() FROM "User";
  INSERT INTO "ProductInventory" ("id","userId","productVariantId","warehouseId","availableStock","updatedAt")
    SELECT "id","id","id","id",42,now() FROM "User";
`;

test("money stays exact and rejects implicit rounding", () => {
  assert.equal(amount("9007199254740993.51").toFixed(2), "9007199254740993.51");
  for (const value of [1.1, 2 ** 53, "0.001", "1e9", Infinity, "10000000000000000000"]) {
    assert.throws(() => amount(value));
  }
});

test("additive migration, scoped Prisma writes and retry behavior", async (t) => {
  const db = await PGlite.create();
  const server = new PGLiteSocketServer({ db, host: "127.0.0.1", port: 0 });
  let prisma;
  t.after(async () => {
    await prisma?.$disconnect();
    await server.stop();
    await db.close();
  });
  await db.exec(sharedSchema());
  await db.exec(fixtures);
  const original = () =>
    Promise.all(
      ["Marketplace", "MarketplaceAccount", "Order", "OrderItem", "ProductInventory"].map(
        async (table) => (await db.query('SELECT * FROM "' + table + '" ORDER BY "id"')).rows,
      ),
    );
  const before = await original();
  await db.exec(migration);
  await db.exec(
    readFileSync(root + "prisma/migrations/20261230160000_snapdeal_settings/migration.sql", "utf8"),
  );
  await db.exec(phase4);
  assert.deepEqual(await original(), before);

  await server.start();
  prisma = new PrismaClient({
    datasourceUrl:
      "postgresql://postgres@" + server.getServerConn() + "/postgres?connection_limit=1&sslmode=disable",
  });
  const context = { workspaceId: "a", actualUserId: "a", marketplaceAccountId: "a", environment: "sandbox" };
  const run = (work, overrides = {}) => withSnapdealData({ ...context, ...overrides }, work, prisma);
  for (const change of [
    { actualUserId: "b" },
    { workspaceId: "b" },
    { marketplaceAccountId: "amazon" },
    { marketplaceAccountId: "b" },
    { environment: "production" },
  ]) {
    await assert.rejects(
      run(() => {}, change),
      /No verified/,
    );
  }
  const sourceUpdatedAt = new Date("2026-01-02T03:04:05.006+05:30");
  const parcel = { orderId: "a", packageReferenceCode: "ref", sourceUpdatedAt };
  const item = {
    orderId: "a",
    orderItemId: "a",
    suborderCode: "sub",
    siStatusCode: "PFF",
    supc: "supc",
    price: "9007199254740993.51",
    sourceUpdatedAt,
  };
  const mapping = { supc: "supc", sellerSku: "sku", productVariantId: "a", productId: "a", warehouseId: "a" };
  const notification = { topicArn: "topic", messageId: "id", notificationType: "OD05" };
  const pricing = {
    kind: "PRICING",
    requestKey: "key",
    lines: [{ supc: "supc", sellingPrice: "90.00", mrp: "100" }],
  };
  for (const first of [true, false]) {
    await run(async (data) => {
      await data.saveConfiguration({
        fetchedAt: sourceUpdatedAt,
        fulfilmentModes: [{ fulfilmentModelCode: "DROPSHIP" }],
      });
      assert.equal(await data.savePackage(parcel), first);
      assert.equal(await data.saveItem(item), first);
      await data.mapProduct(mapping);
      assert.equal(await data.enqueue(pricing), first);
      assert.equal(
        await data.enqueue({
          kind: "INVENTORY",
          requestKey: "key",
          lines: [{ supc: "supc", availableInventory: 12 }],
        }),
        first,
      );
      assert.equal(
        await data.recordSubmission({ kind: "PRICING", requestKey: "key", uploadId: "upload" }),
        first,
      );
      assert.equal((await data.recordNotification(notification)).count, Number(first));
      await data.recordRun({
        operation: "orders",
        runKey: "r",
        processed: 1,
        failed: 0,
        state: "RUNNING",
        finishedAt: null,
      });
    });
  }
  await run(async (data) => {
    assert.equal(await data.saveItem({ ...item, price: "1", sourceUpdatedAt: new Date(0) }), false);
  });
  await run((data) => data.savePackage({ ...parcel, orderId: "other" }), { marketplaceAccountId: "other" });
  await assert.rejects(
    run((data) => data.enqueue({ ...pricing, lines: [{ ...pricing.lines[0], mrp: 101 }] })),
    /reused/,
  );
  await assert.rejects(
    run((data) => data.recordSubmission({ kind: "PRICING", requestKey: "key", uploadId: "changed" })),
    /conflicting/,
  );
  await assert.rejects(
    run((data) => data.savePackage({ ...parcel, orderId: "other" })),
    /identifier conflict/,
  );
  const fk = (error) => error.code === "P2003";
  await assert.rejects(
    run((data) => data.savePackage({ ...parcel, orderId: "b", packageReferenceCode: "bad" })),
    fk,
  );
  await assert.rejects(
    run((data) => data.saveItem({ ...item, orderItemId: "other", suborderCode: "bad" })),
    fk,
  );
  await assert.rejects(
    run((data) => data.mapProduct({ ...mapping, productVariantId: "b", productId: "b" })),
    fk,
  );
  await assert.rejects(
    run((data) => data.mapProduct({ ...mapping, warehouseId: "b" })),
    fk,
  );
  // Isolated fixtures only. No requests leave the local test database.
  Object.assign(process.env, {
    SNAPDEAL_BACKEND_ORIGIN: "https://backend.example.org",
    SNAPDEAL_ENCRYPTION_KEY: randomBytes(32).toString("hex"),
    SNAPDEAL_SANDBOX_APP_ID: "app",
    SNAPDEAL_SANDBOX_CLIENT_ID: "partner",
    SNAPDEAL_SANDBOX_X_AUTH_TOKEN: "test-partner",
  });
  const grant = await prisma.snapdealConnection.findUnique({ where: { id: "a" } });
  const encrypted = encrypt(config("sandbox"), grant, "test-seller");
  await prisma.snapdealConnection.update({ where: { id: "a" }, data: { encrypted } });
  const actor = { workspaceId: "a", actualUserId: "a" };
  const listing = async (url, options) => {
    assert.equal(options.method, "GET");
    assert.equal(url.searchParams.get("supcs"), "supc");
    assert.equal(url.hostname, "staging-apigateway.snapdeal.com");
    return Response.json({ payload: [{ supc: "supc", availableInventory: 7, mrp: 105, sellingPrice: 99 }] });
  };
  for (const op of ["inventory", "pricing"]) {
    assert.equal((await syncSeller(prisma, actor, "a", op, listing)).processed, 1);
  }
  const fixture = n => ({
    packageReferenceCode:"parcel"+n, fulfillmentModelCode:"DROPSHIP_MODEL",updated:1780000000000,awbNo:"awb"+n,
    items:[{suborderCode:"line"+n,orderCode:"order"+n,siReferenceCode:"si"+n,price:1234,productName:"Item",
      skuCode:"sku",supc:"supc",siStatusCode:"PFF",orderDate:1770000000000,updated:1780000000000}]
  });
  let fail=true;
  const requested=[];
  const gateway=async url=>{
    const path=url.pathname.split("/").at(-1);
    const page=url.searchParams.get("pageNumber");
    if(path==="config")return Response.json({payload:{fulfilmentModelCountSRO:[{fulfilmentModelCode:"DROPSHIP",invoiceOption:"NONE"}]}});
    assert.equal(url.searchParams.get("fModes"),"DROPSHIP");
    if(path==="new"){
      requested.push(page);
      if(page==="2"&&fail)return new Response(null,{status:503});
      return Response.json({payload:{packages:page==="1"?Array.from({length:10},(_,i)=>fixture(i)):[fixture(10)]}});
    }
    if(path==="cancelled"){
      assert.ok(+url.searchParams.get("endDate")-url.searchParams.get("startDate")<=604800000);
      return Response.json({payload:{items:[{...fixture(1).items[0],packageReferenceCode:"parcel1",
        fulfillmentModelCode:"DROPSHIP_MODEL",siStatusCode:"OOS",cancellationReason:"OOS"}]}});
    }
    const done=fixture(2);
    delete done.items[0].siStatusCode;
    delete done.updated;
    done.shippedDate=1781000000000;
    return Response.json({payload:{packages:[done]}});
  };
  const sync=opts=>syncOrders(prisma,actor,"a",opts,gateway,async()=>{});
  assert.equal((await sync()).status,502);
  assert.deepEqual(requested,["1","2","2","2"]);
  fail=false;
  requested.length=0;
  assert.equal((await sync()).status,200);
  assert.deepEqual(requested,["2"]);
  assert.equal((await sync()).created,0);
  const imported=await prisma.order.findMany({where:{salesChannel:"SNAPDEAL"},include:{items:true}});
  assert.equal(imported.length,11);
  const check=n=>imported.find(o=>o.channelOrderId==="order"+n);
  assert.equal(check(1).status,"CANCELLED");
  assert.equal(check(2).status,"SHIPPED");
  assert.equal(check(0).trackingId,"awb0");
  assert.equal(check(0).items[0].productVariantId,"a");
  assert.equal(check(0).items.length,1);
  assert.equal(check(0).items[0].sellerSku,"sku");
  assert.equal((await sync({from:1760000000000,to:1760000000000+8*86400000})).status,200);
  const result = await settings(prisma, "a", "a");
  assert.deepEqual(result.accounts.map((s) => s.id).sort(), ["a", "other"]);
  const activity = result.accounts.find((s) => s.id === "a").activity;
  assert.equal(activity.mapped, 1);
  assert.deepEqual(activity.confirmed.sort(), ["inventory", "orders", "pricing"]);
  assert.ok(activity.lastSuccess);
  assert.equal((await syncSeller(prisma, actor, "b", "orders", listing)).status, 403);
  assert.equal((await syncSeller(prisma, actor, "other", "pricing", listing)).code, "NO_MAPPING");
  const denied = await syncSeller(
    prisma,
    actor,
    "a",
    "pricing",
    async () => new Response("private-provider-text", { status: 403 }),
  );
  assert.equal(denied.code, "DENIED");
  const failed = await settings(prisma, "a", "a");
  const details = failed.accounts.find((s) => s.id === "a").activity;
  assert.equal(details.lastError.httpStatus, 403);
  assert.ok(!details.confirmed.includes("pricing"));
  assert.ok(!JSON.stringify(failed).includes("private-provider-text"));
  assert.ok(!JSON.stringify(failed).includes(encrypted));
  assert.ok(!JSON.stringify(failed).includes("test-seller"));
  await prisma.$disconnect();
  const observed = (
    await db.query(
      'SELECT "remoteInventory","remoteSellingPrice"::text AS price FROM "SnapdealProductMapping"',
    )
  ).rows[0];
  assert.deepEqual(observed, { remoteInventory: 7, price: "99.00" });
  await assert.rejects(
    db.exec(`INSERT INTO "SnapdealSellerConfiguration"
    ("workspaceId","marketplaceAccountId","environment","marketplaceId","sellerIdentity")
    VALUES ('a','amazon','SANDBOX','am','unrelated')`),
    { code: "23503" },
  );
  await assert.rejects(
    db.exec(`UPDATE "SnapdealFeedLine" SET "availableInventory"=1 WHERE "kind"='PRICING'`),
    { code: "23514" },
  );
  const [stored] = (
    await db.query('SELECT "price"::text AS price, "sourceUpdatedAt" FROM "SnapdealOrderItemData" WHERE "orderItemId"=\'a\'')
  ).rows;
  assert.equal(stored.price, item.price);
  assert.equal(stored.sourceUpdatedAt.toISOString(), sourceUpdatedAt.toISOString());
  const after=await original();
  for (let i=0;i<before.length;i++) assert.deepEqual(after[i].filter(row=>before[i].some(r=>r.id===row.id)),before[i]);

  await db.exec(`CREATE ROLE scoped;
    GRANT SELECT,INSERT ON ALL TABLES IN SCHEMA public TO scoped;
    SET ROLE scoped;`);
  const visible = async () => (await db.query('SELECT * FROM "SnapdealOrderData"')).rows.length;
  assert.equal(await visible(), 0);
  await db.exec("SET snapdeal.workspace='a'; SET snapdeal.account='a'; SET snapdeal.environment='SANDBOX';");
  assert.equal(await visible(), 12);
  await assert.rejects(
    db.exec(`INSERT INTO "SnapdealSyncLog" ("workspaceId","marketplaceAccountId","environment","operation","runKey")
    VALUES ('a','other','SANDBOX','orders','cross-account')`),
    { code: "42501" },
  );
  await db.exec("SET snapdeal.environment='PRODUCTION';");
  assert.equal(await visible(), 0);
});
