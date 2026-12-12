import test from "node:test";
import assert from "node:assert/strict";
import { nextStatus, similarity } from "../shared/rules";

const tech = { id: 2, name: "Майстер", role: "technician" } as const;
const dispatcher = { id: 1, name: "Диспетчер", role: "dispatcher" } as const;
const work = { technicianId: 2, scheduledAt: new Date(0), status: "scheduled" } as const;
const review = { ...work, status: "in_review" } as const;

test("Від планування до підтвердження", () => {
  const status = nextStatus(work, tech, { type: "start" });
  assert.equal(status, "in_progress");
  assert.equal(nextStatus({ ...work, status }, tech, { type: "submit", result: "Готово" }), "in_review");
  assert.equal(nextStatus(review, dispatcher, { type: "complete" }), "completed");
});

test("Чужі роботи, зміна ролі та пропуск стану заборонені", () => {
  assert.throws(() => nextStatus(work, { ...tech, id: 3 }, { type: "start" }), /FORBIDDEN/);
  assert.throws(() => nextStatus(review, tech, { type: "complete" }), /FORBIDDEN/);
  assert.throws(() => nextStatus(work, dispatcher, { type: "complete" }), /INVALID_TRANSITION/);
  assert.throws(() => nextStatus({ ...work, status: "in_progress" }, tech,
    { type: "submit", result: " " }), /INVALID_INPUT/);
});

test("Для повторного виїзду потрібні причина та новий час у майбутньому", () => {
  const action = { type: "revisit", reason: "Потрібна деталь", scheduledAt: new Date(2000) } as const;
  assert.equal(nextStatus(review, dispatcher, action, new Date(1000)), "scheduled");
  assert.throws(() => nextStatus(review, dispatcher, action, new Date(3000)), /INVALID_INPUT/);
  assert.throws(() => nextStatus(review, dispatcher, { ...action, reason: "" }, new Date(1000)), /INVALID_INPUT/);
});

test("Майстер записує причину, новий час визначає диспетчер", () => {
  const active = { ...work, status: "in_progress" } as const;
  const request = { type: "request_revisit", reason: "Немає деталі" } as const;
  assert.throws(() => nextStatus(active, dispatcher, request), /FORBIDDEN/);
  assert.throws(() => nextStatus(active, tech, { ...request, reason: " " }), /INVALID_INPUT/);
  const pending = { ...work, status: nextStatus(active, tech, request) };
  assert.equal(pending.status, "revisit_requested");
  const revisit = { type: "revisit", scheduledAt: new Date(2000) } as const;
  assert.throws(() => nextStatus(pending, tech, revisit), /FORBIDDEN/);
  assert.throws(() => nextStatus(pending, dispatcher, { type: "complete" }), /INVALID_TRANSITION/);
  assert.equal(nextStatus(pending, dispatcher, revisit, new Date(1000)), "scheduled");
});

test("Схожість за обладнанням, під’їздом та системою будинку", () => {
  const request = { buildingId: 1, entranceId: 2, equipmentId: 4, system: "lift" } as const;
  const candidate = { ...request, status: "scheduled" } as const;
  assert.equal(similarity(request, candidate), 3);
  assert.equal(similarity(request, { ...candidate, equipmentId: null }), 2);
  assert.equal(similarity(request, { ...candidate, entranceId: null, equipmentId: null }), 1);
  for (const mismatch of [{ status: "completed" }, { buildingId: 2 }, { system: "water" },
    { entranceId: 3 }, { equipmentId: 6 }] as const) {
    assert.equal(similarity(request, { ...candidate, ...mismatch }), 0);
  }
});
