import test from "node:test";
import assert from "node:assert/strict";
import { suggestions, prioritize, stateOf, interval, scope } from "../apps/web/works";
import type { Work } from "../apps/web/publicApi";

const buildings = [
  { id: 1, address: "вул. Тихого Саду, 12" },
  { id: 2, address: "пров. Сонячних Дахів, 7" },
  { id: 3, address: "вул. Срібних Озер, 24" },
];
const outage = { from: "2026-12-12T12:00:00Z", to: "2026-12-12T14:00:00Z" };
const lift: Work = {
  id: 1, entrance: 2, title: "Ремонт ліфта", system: "lift",
  scheduledAt: outage.from, status: "in_progress", outage,
};
const now = Date.parse(outage.from);

test("empty input and street prefixes do not list all buildings", () => {
  for (const input of ["", " ", ".", "вул.", "пров."]) {
    assert.deepEqual(suggestions(buildings, input), []);
  }
});

test("partial Ukrainian addresses accept abbreviations, numbers and mixed case", () => {
  assert.deepEqual(suggestions(buildings, "вулиця ТИХ, 12"), [buildings[0]]);
  assert.deepEqual(suggestions(buildings, "соняч"), [buildings[1]]);
  assert.deepEqual(suggestions(buildings, "24 озер"), [buildings[2]]);
  assert.deepEqual(suggestions(buildings, "озер 12"), []);
});

test("an outage is active from its start until its end, never on completed work", () => {
  assert.equal(stateOf(lift, now - 1), "active");
  assert.equal(stateOf(lift, now), "outage");
  assert.equal(stateOf(lift, Date.parse(outage.to)), "active");
  assert.equal(stateOf({ ...lift, status: "completed" }, now), "done");
  assert.equal(stateOf({ ...lift, outage: null, status: "scheduled" }, now), "planned");
});

test("sort outages first and retain distinct entrances for the same system", () => {
  const scheduled: Work = { ...lift, id: 2, entrance: null, status: "scheduled", outage: null };
  const other: Work = { ...lift, id: 3, entrance: 1, status: "revisit_requested", outage: null };
  const done: Work = { ...lift, id: 4, status: "completed" };
  assert.deepEqual(prioritize([done, scheduled, other, lift], now), [lift, other, scheduled, done]);
  assert.equal(scope(scheduled), "Увесь будинок");
  assert.equal(scope(lift), "Під’їзд №2");
});

test("Kyiv local dates and times on either side of midnight", () => {
  assert.equal(interval(outage, now), "Сьогодні, 14:00 – 16:00");
  const overnight = { from: "2026-12-12T21:30:00Z", to: "2026-12-12T22:15:00Z" };
  assert.match(interval(overnight, now), /^Сьогодні, 23:30 – 13 грудня 2026.*00:15$/);
});
