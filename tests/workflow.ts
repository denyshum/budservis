import assert from "node:assert/strict";
import { once } from "node:events";
import { app } from "../apps/api";
import { pool } from "../db/client";
import { findTechnician, linkTelegram } from "../shared/staff";
import { testTelegramWorkflows } from "./telegram-workflow";
import {
  actOnWork, createDraft, deleteDraft, getDraft, residentRequest, residentRequests,
  submitDraft, updateDraft, workDetails, WorkflowError,
} from "../shared/workflow";

assert.match(process.env.POSTGRES_DB ?? "", /^budservis_test_[a-f0-9]{20}$/);
assert.ok(!process.env.DATABASE_URL);
const server = app.listen(0, "127.0.0.1");
await once(server, "listening");
const address = server.address();
assert.ok(address && typeof address === "object");
const base = "http://127.0.0.1:" + address.port + "/api/";

function session() {
  let cookie = "";
  return async (path: string, body?: unknown, expected: number | number[] = 200, method = body ? "POST" : "GET") => {
    const response = await fetch(base + path, {
      method, headers: { cookie, "Content-Type": "application/json" }, body: JSON.stringify(body),
    });
    const data = response.status===204 ? null : await response.json();
    const allowed = Array.isArray(expected) ? expected : [expected];
    assert.ok(allowed.includes(response.status), method + " " + path + " HTTP " + response.status);
    if (path === "auth/login") cookie = response.headers.get("set-cookie")!.split(";")[0]!;
    if (response.status >= 400) assert.ok(data.error.code && data.error.message);
    return data;
  };
}

const dispatch = session(), master = session(), other = session();
const alice = "910000001", bob = "910000002";
const lift = { buildingId: 1, system: "lift", entranceId: 2 };
const future = (hours: number) => new Date(Date.now() + hours * 3600000).toISOString();
const scheduledAt = future(24);
const defaults = { title: "Ремонт ліфта", technicianId: 2, scheduledAt };
const outage = { from: scheduledAt, to: future(26) };
const error = (code: string) => (e: unknown) => e instanceof WorkflowError && e.code === code;

async function liveWorkspace() {
  await dispatch("workspace/events", undefined, 401);
  const login = await fetch(base + "auth/login", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ login: "dispatcher", password: process.env.DEMO_PASSWORD }),
  });
  const cookie = login.headers.get("set-cookie")!.split(";")[0]!;
  const stream = await fetch(base + "workspace/events", {
    headers: { cookie }, signal: AbortSignal.timeout(8000),
  });
  assert.match(stream.headers.get("content-type")!, /text\/event-stream/);
  const reader = stream.body!.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  async function nextRefresh() {
    while (!buffer.includes("data: refresh\n\n")) {
      const { done, value } = await reader.read();
      assert.ok(!done);
      buffer += value;
    }
    assert.match(buffer, /^(retry: 2500\n\n)?data: refresh\n\n$/);
    buffer = "";
  }
  try {
    await nextRefresh();
    // The fixture DB is isolated. A write in another connection must wake the browser.
    await pool.query("UPDATE requests SET description = description WHERE id = 1");
    await nextRefresh();
    console.log("OK · SSE, авторизація та сигнал без даних мешканця.");
  } finally {
    await reader.cancel();
  }
}

async function drafts() {
  const draft = await createDraft(alice, {});
  assert.equal(draft.description, null);
  assert.deepEqual(await getDraft(alice), draft);
  assert.equal(await getDraft(bob), null);
  await assert.rejects(createDraft(alice, {}), error("DRAFT_EXISTS"));
  await assert.rejects(updateDraft(bob, { description: "Чужа" }), error("NOT_FOUND"));
  await assert.rejects(deleteDraft(bob), error("NOT_FOUND"));
  await assert.rejects(submitDraft(alice), error("INVALID_INPUT"));
  await assert.rejects(updateDraft(alice, { ...lift, entranceId: 3 }), error("INVALID_INPUT"));
  await assert.rejects(updateDraft(alice, { ...lift, system: "invalid" }), error("INVALID_INPUT"));
  const edited = await updateDraft(alice, { ...lift, description: " Несправність " });
  assert.equal(edited.entranceId, 2);
  assert.equal(edited.description, "Несправність");
  assert.deepEqual(await getDraft(alice), edited);
  assert.equal((await dispatch("requests")).items.length, 5);
  await deleteDraft(alice);
  assert.equal(await getDraft(alice), null);
  console.log("OK · PostgreSQL CRUD, власник, валідація та невидимість чернеток.");
}

async function elevators() {
  await createDraft(alice, { ...lift, description: "Не їде ліфт" });
  await createDraft(bob, { ...lift, description: "Не реагує на кнопку" });
  const first = await submitDraft(alice);
  const results = await Promise.allSettled([submitDraft(bob), submitDraft(bob)]);
  const success = results.find(r => r.status === "fulfilled");
  assert.ok(success && results.some(r => r.status === "rejected" && error("NOT_FOUND")(r.reason)));
  const second = success.value;
  assert.equal(await getDraft(alice), null);
  assert.equal(first.status, "submitted");
  assert.deepEqual(await residentRequests(alice), [first]);
  await assert.rejects(residentRequest(alice, second.id), error("NOT_FOUND"));
  const queue = await dispatch("requests?unassigned=true");
  assert.deepEqual(queue.items.map((r: { id: number }) => r.id), [second.id, first.id, 5]);
  assert.ok(!JSON.stringify(queue).includes("residentTelegramId"));
  await master("requests", undefined, 403);
  await master("works", { ...lift, ...defaults }, 403);
  await dispatch("works", { ...lift, ...defaults, technicianId: 1 }, 400);
  await dispatch("works", { ...lift, ...defaults, requestIds: [first.id, 5] }, 409);
  assert.equal((await dispatch("works")).items.length, 3);
  const work = await dispatch("works", { ...lift, ...defaults, requestIds: [first.id] }, 201);
  const path = "works/" + work.id;
  const suggestions = await dispatch("requests/" + second.id + "/similar-works");
  assert.deepEqual(suggestions.items, [{
    id: work.id, score: 2, title: defaults.title, status: "scheduled", scheduledAt,
  }]);
  assert.equal((await dispatch("requests/" + second.id)).workId, null);
  await dispatch(path + "/requests", { requestIds: [second.id, first.id] }, 409);
  assert.equal((await dispatch("requests/" + second.id)).workId, null);
  assert.deepEqual((await dispatch(path + "/requests", { requestIds: [second.id] })).requestIds, [first.id, second.id]);
  await other(path, undefined, 403);
  await other(path + "/actions", { type: "start" }, 403);
  await dispatch(path, { status: "completed" }, 400, "PATCH");
  await dispatch(path, { publicTitle: "Перевірка", outage: { from: outage.to, to: outage.from } }, 400, "PATCH");
  const { revision } = await dispatch(path);
  await dispatch(path, { publicTitle: "Перевірка", outage, expectedRevision: revision }, 200, "PATCH");
  await dispatch(path, { publicTitle: null, expectedRevision: revision }, 409, "PATCH");
  const published = (await dispatch("public/works?buildingId=1")).items.find((w: { id: number }) => w.id === work.id);
  assert.deepEqual(published, {
    id: work.id, entrance: 2, system: "lift", status: "scheduled", title: "Перевірка", scheduledAt, outage,
  });
  const detail = await master(path);
  assert.equal(detail.requests.length, 2);
  assert.ok(!JSON.stringify(detail).includes("residentTelegramId"));
  await master(path + "/actions", { type: "submit", result: "Передчасно" }, 409);
  await master(path + "/actions", { type: "start", expectedRevision: revision }, 409);
  await master(path + "/actions", { type: "start", expectedRevision: detail.revision });
  await dispatch(path, { technicianId: 3 }, 409, "PATCH");
  await master(path + "/actions", { type: "submit", result: " " }, 400);
  const review = await master(path + "/actions", { type: "submit", result: "Замінено реле" });
  assert.equal(review.status, "in_review");
  await dispatch(path + "/actions", { type: "complete" });
  await dispatch(path + "/actions", { type: "complete" }, 409);
  assert.equal((await residentRequest(alice, first.id)).status, "completed");
  assert.equal((await residentRequest(bob, second.id)).status, "completed");
  assert.deepEqual((await dispatch("requests/" + second.id + "/similar-works")).items, []);
  const history = (await dispatch(path)).events;
  assert.deepEqual(history.map((e: { type: string }) => e.type),
    ["schedule", "link", "link", "publish", "start", "submit", "complete"]);
  assert.deepEqual(history[2].requestIds, [second.id]);
  assert.deepEqual(history[3].publication.outage, outage);
  assert.equal(history[5].note, review.result);
  console.log("OK · заявки", first.id, second.id, "→ ліфт, збіг 2 → робота", work.id, "→ completed. Права й журнал.");
}

async function ventilation() {
  const plan = { ...defaults, buildingId: 1, system: "ventilation", title: "Огляд вентиляції" };
  const a = await dispatch("works", plan, 201);
  const b = await dispatch("works", { ...plan, requestIds: [] }, 201);
  assert.deepEqual(a.requestIds, []);
  await createDraft(alice, { buildingId: 1, system: "ventilation", description: "Немає тяги" });
  const request = await submitDraft(alice);
  const race = await Promise.all([a, b].map(work =>
    dispatch("works/" + work.id + "/requests", { requestIds: [request.id] }, [200, 409])));
  assert.equal(race.filter(r => r.error?.code === "REQUEST_ALREADY_LINKED").length, 1);
  const path = "works/" + race.find(r => r.id).id;
  const changed = await dispatch(path, {
    technicianId: 3, scheduledAt: future(28), publicTitle: plan.title, outage,
  }, 200, "PATCH");
  assert.equal(changed.events.at(-2).technicianId, 3);
  await master(path, undefined, 403);
  const { code } = await other("auth/telegram-code", {}, 201);
  assert.ok(await linkTelegram(code, "910000003"));
  const tech = await findTechnician("910000003");
  assert.ok(tech);
  await assert.rejects(workDetails(tech, 1), error("FORBIDDEN"));
  await assert.rejects(actOnWork(tech, 1, { type: "start" }), error("FORBIDDEN"));
  const workId = changed.id;
  await actOnWork(tech, workId, { type: "start" });
  const reason = "Потрібні матеріали";
  await other(path + "/actions", { type: "request_revisit", reason, scheduledAt }, 400);
  await actOnWork(tech, workId, { type: "request_revisit", reason });
  assert.equal((await workDetails(tech, workId)).revisitReason, reason);
  assert.equal((await residentRequest(alice, request.id)).status, "revisit_requested");
  await other(path + "/actions", { type: "revisit", scheduledAt }, 403);
  await dispatch(path + "/actions", { type: "revisit", scheduledAt: changed.scheduledAt }, 400);
  await dispatch(path + "/actions", { type: "revisit", scheduledAt: future(48) });
  const rescheduled = await dispatch(path);
  assert.equal(rescheduled.outage, null);
  assert.equal(rescheduled.revisitReason, null);
  assert.equal(rescheduled.events.at(-2).note, reason);
  assert.equal(rescheduled.requests[0].id, request.id);
  await other(path + "/actions", { type: "start" });
  await actOnWork(tech, workId, { type: "submit", result: "Виконано" });
  await dispatch(path + "/actions", { type: "revisit", reason: "Уточнити", scheduledAt: future(72) });
  assert.equal((await dispatch(path)).result, null);
  await dispatch(path, { publicTitle: null }, 200, "PATCH");
  assert.ok(!(await dispatch("public/works?buildingId=1")).items.some((w: { id: number }) => w.id === workId));
  console.log("OK · вентиляція, план без заявок, конкурентна прив’язка, зміна майстра, Telegram і повторний виїзд.");
}

try {
  await liveWorkspace();
  await dispatch("requests", undefined, 401);
  for (const [call, login] of [[dispatch, "dispatcher"], [master, "master1"], [other, "master2"]] as const) {
    await call("auth/login", { login, password: process.env.DEMO_PASSWORD });
  }
  assert.equal((await dispatch("technicians")).items.length, 2);
  assert.equal((await master("buildings/1/entrances")).entrances.length, 2);
  await drafts();
  await elevators();
  await ventilation();
  const techProfile={name:"Тестовий майстер",specialties:["water"],login:"water-test",password:process.env.DEMO_PASSWORD,available:true};
  await master("technicians",techProfile,403);
  const created=await dispatch("technicians",techProfile,201);
  assert.ok(created.id && !("passwordHash" in created));
  await dispatch("technicians",techProfile,409);
  const technician=session();
  await technician("auth/login",{login:techProfile.login,password:techProfile.password});
  const own=await technician("workspace");
  assert.equal(own.people.length,1);
  assert.equal(own.jobs.length,0);
  assert.equal(own.items.length,0);
  assert.equal(own.user.role,"technician");
  await technician("technicians/"+created.id,{available:false},403,"PATCH");
  await dispatch("works",{...defaults,...lift,technicianId:created.id},400);
  await dispatch("technicians/"+created.id,{available:false},200,"PATCH");
  await dispatch("works",{...defaults,buildingId:1,system:"water",technicianId:created.id},400);
  await dispatch("works",{...defaults,...lift,technicianId:created.id},400);
  await dispatch("technicians/"+created.id,{available:true,specialties:["lift","water"]},200,"PATCH");
  const plan=await dispatch("works",{...defaults,...lift,technicianId:created.id},201);
  const waterWork=await dispatch("works",{...defaults,buildingId:1,system:"water",technicianId:created.id},201);
  await dispatch("works/"+waterWork.id,{technicianId:3},400,"PATCH");
  await dispatch("technicians/"+created.id,{specialties:["lift"]},200,"PATCH");
  await dispatch("works/"+waterWork.id,{scheduledAt:future(48)},200,"PATCH");
  const mine=await technician("workspace");
  assert.deepEqual(mine.jobs.map((w:{id:number})=>w.id),[plan.id,waterWork.id]);
  const all=await dispatch("workspace");
  assert.ok(all.items.length>0 && all.people.length===3);
  assert.doesNotMatch(JSON.stringify(all),/passwordHash|residentTelegramId|telegramId|tokenHash/);
  console.log("OK · кабінет, профілі майстрів, обмеження видимості й призначень.");
  await testTelegramWorkflows(dispatch, master);
} finally {
  server.close();
  await pool.end();
}
