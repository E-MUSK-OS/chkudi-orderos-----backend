import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PrismaClient } from "@prisma/client";
import { fulfillment } from "../../src/services/myntraFulfillment.js";

test("Prisma commits one list for duplicate submissions and rolls back a failed write", async t => {
  try {
    import.meta.resolve("@electric-sql/pglite");
    import.meta.resolve("@electric-sql/pglite-socket");
  } catch {
    return t.skip("Install the PGlite test dependencies to run the Prisma fixture.");
  }
  const { PGlite } = await import("@electric-sql/pglite");
  const { PGLiteSocketServer } = await import("@electric-sql/pglite-socket");
  const db = await PGlite.create();
  const server = new PGLiteSocketServer({ db, host: "127.0.0.1", port: 0 });
  let prisma;
  t.after(async () => {
    await prisma?.$disconnect();
    await server.stop();
    await db.close();
  });
  await db.exec(`CREATE TABLE "User" ("id" TEXT PRIMARY KEY);
    INSERT INTO "User" VALUES ('u');`);
  for (const migration of ["20261218094000_add_myntra_orders", "20261223104000_add_myntra_picklists_returns_and_user_relations"]) {
    await db.exec(await readFile(new URL("../../prisma/migrations/" + migration + "/migration.sql", import.meta.url), "utf8"));
  }
  await db.exec(`ALTER TABLE "Myntra_Orders" ADD CONSTRAINT reject_test_write
    CHECK ("sellerOrderId" <> 'fail' OR "picklistId" IS NULL)`);
  await server.start();
  prisma = new PrismaClient({
    datasourceUrl: "postgresql://postgres@" + server.getServerConn() + "/postgres?connection_limit=1&sslmode=disable",
  });
  const data = { userId: "u", marketplaceAccountId: "a", warehouse: "w", quantity: 1,
    orderLineIds: [{ orderLineId: "1", status_code: "WP", warehouse: "w" }] };
  await prisma.myntraOrder.createMany({ data: ["one", "fail"].map(sellerOrderId => ({ ...data, sellerOrderId })) });
  const flow = fulfillment({
    prisma,
    connect: async () => ({ account: { id: "a" } }),
    call: async (_, method, path) => {
      assert.equal(method, "GET");
      return { ...data, sellerOrderId: path.split("/").at(-1), businessModel: "PPMP" };
    },
    extract: order => order,
  });
  const [a, b] = await Promise.all([flow.pick("u", ["one"]), flow.pick("u", ["one"])]);
  assert.deepEqual(a.picklistAssignments, b.picklistAssignments);
  await assert.rejects(flow.pick("u", ["fail"]));
  assert.equal(await prisma.myntraPicklist.count(), 1);
  const failed = await prisma.myntraOrder.findFirst({ where: { sellerOrderId: "fail" } });
  assert.equal(failed.status, "OPEN");
  assert.equal(failed.picklistId, null);
});
