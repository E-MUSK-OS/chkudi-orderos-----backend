import test from "node:test";
import assert from "node:assert/strict";
import { expectedParcels, startRun, finishPrintedBatch } from "../src/services/amazonProcessingReport.service.js";

test("packing ends only after all 110 matched rows print, regardless of unmatched rows", async () => {
  const writes = [];
  const tx = { $executeRaw: async (_, ...values) => writes.push(values) };
  const results = Array.from({ length: 110 }, (_, index) => ({ index, isMatch: true }));
  const printed = new Set(results.slice(0, 109).map(row => row.index));
  const unmatched = { index: 110, isMatch: false };
  results.push(unmatched);
  const finish = rows => finishPrintedBatch(tx, "owner", "batch", "staff", rows, printed);
  await finish([]);
  await finish([unmatched]);
  assert.equal(writes.length, 0);
  await finish(results);
  assert.deepEqual(writes, [["owner", "batch"]]);
  writes.length = 0;
  printed.add(109);
  await finish(results);
  assert.deepEqual(writes, [["owner", "batch"], ["staff", "owner", "batch"]]);
});

test("only distinct matched Amazon tracking numbers require scanning", () => {
  const list = [" awb-1 ", "AWB-1", "-", "N/A", "", "AWB-2"].map((awb) => ({
    awb,
    isMatch: true,
    orderNumber: "split",
  }));
  list.push({ awb: "unused", isMatch: false });
  assert.deepEqual(expectedParcels(list), [
    { awb: "AWB-1", orderId: "split" },
    { awb: "AWB-2", orderId: "split" },
  ]);
});

test("start includes file processing and upload before the server's background work", async () => {
  const writes = [];
  const tx = { $executeRaw: async (_, ...values) => writes.push(values) };
  const batch = {
    id: "b",
    userId: "owner",
    batchNumber: "batch",
    results: [],
    summary: { processingElapsedMs: 15000 },
  };
  await startRun(tx, batch, "operator", new Date(50000), 45000);
  assert.deepEqual(writes[0], ["b", "owner", "batch", "operator", new Date(30000), new Date(50000)]);
});
