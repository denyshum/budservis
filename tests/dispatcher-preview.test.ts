import test from "node:test";
import assert from "node:assert/strict";
import { unpack, matchFor, day, instant, localInput, type Snapshot } from "../apps/web/tickets";
import { matches, compare, emptySearch, none } from "../apps/web/Filters";
const date = day() + "T10:00:00Z";
const target = { buildingId: 2, entranceId: 4, equipmentId: 6, system: "lift" };
const data = {
  homes: [{ id: 2, address: "пров. Сонячних Дахів, 7" }],
  entries: [{ id: 4, number: 2 }],
  assets: [{ id: 6, name: "Ліфт №2" }],
  people: [{ id: 3, name: "Анна Кленова" }],
  jobs: [
    { ...target, id: 102, title: "Ремонт", status: "in_progress", scheduledAt: date, technicianId: 3 },
  ],
  items: [128, 125, 123, 120].map((id) => ({
    ...target,
    id,
    system: id === 125 ? "heating" : id === 120 ? "water" : "lift",
    description: "Опис",
    createdAt: date,
    workId: id === 123 ? 102 : null,
  })),
} as unknown as Snapshot;
const { items, jobs } = unpack(data);
test("Ліфт або опалення, разом з діапазоном дат та виконавцем", () => {
  const filter = {
    ...none,
    systems: ["lift", "heating"] as ("lift" | "heating")[],
    from: day(),
    to: day(),
  };
  const search = { ...emptySearch, filter };
  assert.deepEqual(
    items.filter((t) => matches(t, search)).map((t) => t.id),
    [128, 125, 123],
  );
  assert.deepEqual(
    items.filter((t) => matches(t, { ...search, filter: { ...filter, tech: "3" } })).map((t) => t.id),
    [123],
  );
});
test("Пошук розрізняє заявку та роботу з однаковим номером", () => {
  const t = items.find((t) => t.id === 123)!;
  const work = t.job!;
  assert.equal(matches(t, { ...emptySearch, query: "З-123" }), true);
  assert.equal(matches(t, { ...emptySearch, query: "Р-123" }), false);
  assert.equal(matches(work, { ...emptySearch, query: "З-123" }, [t]), true);
  assert.equal(matches(work, { ...emptySearch, query: "Р-102" }), true);
});
test("Сортування враховує дату, потім час", () => {
  const a = { ...items[0]!, date: day(-1), time: "23:59" },
    b = { ...items[1]!, date: day(), time: "00:01" };
  assert.ok(compare(a, b, "asc") < 0);
  assert.ok(compare(a, b, "desc") > 0);
});

test("Дві заявки на один ліфт зберігають спільну роботу", () => {
  const [lift] = items;
  assert.equal(matchFor(lift!, jobs)?.id, 102);
  assert.equal(matchFor({ ...lift!, entranceId: 1 }, jobs), undefined);
  const linked = unpack({
    ...data,
    items: data.items.map((t) => (t.id === 128 ? { ...t, workId: 102 } : t)),
  }).items.filter((t) => t.job?.id === 102);
  assert.deepEqual(
    linked.map((t) => t.id),
    [128, 123],
  );
  assert.ok(linked.every((t) => !matchFor(t, jobs)));
});
test("Час введено за Києвом незалежно від часового поясу пристрою", () => {
  assert.equal(instant("2026-01-10T09:30"), "2026-01-10T07:30:00.000Z");
  assert.equal(localInput(instant("2026-07-10T09:30")), "2026-07-10T09:30");
  assert.throws(() => instant("2026-03-29T03:15"));
  assert.throws(() => instant("2026-10-25T03:15"));
});
