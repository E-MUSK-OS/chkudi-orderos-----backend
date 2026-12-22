import test from "node:test";
import assert from "node:assert/strict";
import { buildCountEvent } from "../src/utils/stockCountTiming.js";

const at = (seconds) => new Date(Date.UTC(2026, 11, 22, 10, 0, seconds));
const empty = () => ({
  startedAt: at(0), updatedAt: at(0), countedVariantIds: [], variantTimings: [],
});

function done(session, id, quantity, time) {
  const event = buildCountEvent(session, id, "SKU-" + id, quantity, at(time));
  if (event) {
    session.countedVariantIds = event.ids;
    session.variantTimings.push(event.timing);
    session.updatedAt = new Date(event.timing.endedAt);
  }
  return event;
}

test("automatic intervals run from Start to Done and then previous Done to Done", () => {
  const session = empty();
  done(session, "S", 50, 150);
  done(session, "M", 80, 360);
  done(session, "L", 0, 420);
  assert.deepEqual(session.variantTimings.map(v => v.durationMs), [150000, 210000, 60000]);
  assert.equal(session.variantTimings[1].startedAt, session.variantTimings[0].endedAt);
});

test("duplicate Done does not reset the clock or add units", () => {
  const session = empty();
  done(session, "A", 3, 15);
  assert.equal(done(session, "A", 3, 21), null);
  assert.equal(done(session, "B", 1, 30).timing.durationMs, 15000);
});

test("correcting a quantity records extra time without duplicating the product", () => {
  const session = empty();
  done(session, "A", 5, 20);
  done(session, "B", 2, 30);
  const correction = done(session, "A", 4, 35);
  assert.equal(correction.unitsDelta, -1);
  assert.deepEqual(correction.ids, ["A", "B"]);
  assert.equal(correction.timing.durationMs, 5000);
});

test("a session started before rollout uses its last recorded Done", () => {
  const session = { ...empty(), countedVariantIds: ["A"], updatedAt: at(40) };
  assert.equal(done(session, "B", 2, 50).timing.durationMs, 10000);
});
