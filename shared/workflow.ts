import { and, eq, inArray, ne, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "../db/client";
import { buildings, events, questions, requests, users, works } from "../db/schema";
import type { Profile, System } from "./domain";
import { WorkflowError } from "./errors";
import { readRequests, staffRequest } from "./requests";
import { queueUpdates } from "./notifications";
import { nextStatus, similarity } from "./rules";
import { dispatcher, found, id, note, parse, resolveEntrance, target, type Tx } from "./validation";

export { WorkflowError } from "./errors";
export {
  listBuildings, buildingEntrances, createDraft, getDraft, updateDraft, deleteDraft, submitDraft,
  residentLocation, saveResidentLocation, residentRequests, residentRequest, staffRequests, staffRequest,
} from "./requests";

type Work = typeof works.$inferSelect;
const title = z.string().trim().min(1).max(200);
const instant = z.iso.datetime({ offset: true }).transform(value => new Date(value)).pipe(z.date());
const ids = z.array(id).refine(values => new Set(values).size === values.length);
const version = { expectedRevision: z.int().min(0).max(2147483647).optional() };
const newWork = z.strictObject({
  ...target, title, technicianId: id, scheduledAt: instant, requestIds: ids.default([]),
});
const change = z.strictObject({
  ...version,
  technicianId: id.optional(), scheduledAt: instant.optional(), publicTitle: title.nullish(),
  outage: z.strictObject({ from: instant, to: instant }).refine(v => v.to > v.from).nullish(),
}).refine(({ expectedRevision, ...value }) => Object.keys(value).length > 0);
const actions = z.discriminatedUnion("type", [
  z.strictObject({ ...version, type: z.literal("start") }),
  z.strictObject({ ...version, type: z.literal("submit"), result: note }),
  z.strictObject({ ...version, type: z.literal("request_revisit"), reason: note }),
  z.strictObject({ ...version, type: z.literal("revisit"), scheduledAt: instant, reason: note.optional() }),
  z.strictObject({ ...version, type: z.literal("complete") }),
]);

export const workRevision = sql<number>`coalesce((select max(id) from work_events where work_id = works.id), 0)`;

async function checkRevision(tx: Tx, work: Work, expected: number | undefined) {
  if (expected === undefined) return;
  const [row] = await tx.select({ revision: workRevision }).from(works).where(eq(works.id, work.id));
  if (row?.revision !== expected) {
    throw new WorkflowError("INVALID_TRANSITION", "Роботу вже оновлено. Відкрийте її актуальну картку та повторіть дію.");
  }
}

export function technicians(user: Profile) {
  dispatcher(user);
  return db.select({ id: users.id, name: users.name }).from(users)
    .where(eq(users.role, "technician")).orderBy(users.id);
}

async function checkAssignment(tx: Tx, system: System, technicianId?: number, scheduledAt?: Date) {
  if (scheduledAt && scheduledAt <= new Date()) {
    throw new WorkflowError("INVALID_INPUT", "Виберіть час у майбутньому.");
  }
  if (technicianId) {
    const [tech] = await tx.select({
      role: users.role, available: users.available, specialties: users.specialties,
    }).from(users).where(eq(users.id, technicianId)).for("share");
    if (tech?.role !== "technician" || !tech.available) {
      throw new WorkflowError("INVALID_INPUT", "Виберіть доступного майстра.");
    }
    if (!tech.specialties.includes(system)) {
      throw new WorkflowError("INVALID_INPUT", "У профілі майстра немає спеціалізації для цієї системи.");
    }
  }
}

export async function similarWorks(user: Profile, requestId: number) {
  const request = await staffRequest(user, requestId);
  const candidates = await db.select({
    id: works.id, title: works.title, status: works.status, scheduledAt: works.scheduledAt,
    buildingId: works.buildingId, system: works.system, entranceId: works.entranceId,
  }).from(works).where(and(eq(works.buildingId, request.buildingId),
    eq(works.system, request.system), ne(works.status, "completed")))
    .orderBy(works.scheduledAt, works.id);
  return candidates.map(work => ({
    id: work.id, title: work.title, status: work.status, scheduledAt: work.scheduledAt,
    score: similarity(request, work),
  })).filter(item => item.score > 0).sort((a, b) => b.score - a.score);
}

async function lockedWork(tx: Tx, workId: number) {
  const [work] = await tx.select().from(works).where(eq(works.id, parse(id, workId))).for("update");
  return found(work);
}

async function record(tx: Tx, actor: Profile, work: Work, event: Omit<typeof events.$inferInsert,
  "workId" | "actorId" | "technicianId" | "id" | "createdAt">, previous?: Work) {
  const [created] = await tx.insert(events).values({
    ...event, workId: work.id, actorId: actor.id, technicianId: work.technicianId, createdAt: new Date(),
  }).returning();
  await queueUpdates(tx, work, found(created), previous);
}

async function attach(tx: Tx, actor: Profile, work: Work, requestIds: number[]) {
  if (work.status === "completed") throw new WorkflowError("INVALID_TRANSITION");
  // Lock in ID order even if two dispatchers select overlapping batches in reverse order.
  const rows = await tx.select().from(requests).where(inArray(requests.id, requestIds))
    .orderBy(requests.id).for("update");
  if (rows.length !== requestIds.length) throw new WorkflowError("NOT_FOUND");
  for (const request of rows) {
    if (request.workId !== null) throw new WorkflowError("REQUEST_ALREADY_LINKED");
    if (!similarity(request, work)) throw new WorkflowError("INCOMPATIBLE_TARGET");
  }
  await tx.update(requests).set({ workId: work.id }).where(inArray(requests.id, requestIds));
  await record(tx, actor, work, { type: "link", requestIds });
}

export function createWork(actor: Profile, input: unknown) {
  dispatcher(actor);
  const { requestIds, ...fields } = parse(newWork, input);
  return db.transaction(async tx => {
    const entranceId = await resolveEntrance(tx, fields);
    await checkAssignment(tx, fields.system, fields.technicianId, fields.scheduledAt);
    const work = found((await tx.insert(works).values({ ...fields, entranceId }).returning())[0]);
    await record(tx, actor, work, { type: "schedule", scheduledAt: work.scheduledAt });
    if (requestIds.length) await attach(tx, actor, work, requestIds);
    return { id: work.id, status: work.status, requestIds };
  });
}

export function linkRequests(actor: Profile, workId: number, input: unknown) {
  dispatcher(actor);
  const { requestIds } = parse(z.strictObject({ requestIds: ids.min(1) }), input);
  return db.transaction(async tx => {
    const work = await lockedWork(tx, workId);
    await attach(tx, actor, work, requestIds);
    const all = await tx.select({ id: requests.id }).from(requests)
      .where(eq(requests.workId, workId)).orderBy(requests.id);
    return { id: workId, requestIds: all.map(row => row.id) };
  });
}

function publication(work: Work) {
  return {
    publicTitle: work.publicTitle,
    outage: work.outageFrom && work.outageTo
      ? { from: work.outageFrom.toISOString(), to: work.outageTo.toISOString() } : null,
  };
}

async function details(tx: Tx, work: Work) {
  const { outageFrom: _from, outageTo: _to, ...fields } = work;
  const [building] = await tx.select().from(buildings).where(eq(buildings.id, work.buildingId));
  const [tech] = await tx.select({ name: users.name }).from(users).where(eq(users.id, work.technicianId));
  const timeline = await tx.select().from(events).where(eq(events.workId, work.id)).orderBy(events.id);
  return {
    ...fields, ...publication(work), address: found(building).address, technician: found(tech).name,
    requests: await readRequests(eq(requests.workId, work.id), tx),
    events: timeline, revision: timeline.at(-1)?.id ?? 0,
  };
}

export function workDetails(actor: Profile, workId: number) {
  return db.transaction(async tx => {
    const [row] = await tx.select().from(works).where(eq(works.id, parse(id, workId))).for("share");
    const work = found(row);
    if (actor.role !== "dispatcher" && actor.id !== work.technicianId) throw new WorkflowError("FORBIDDEN");
    return details(tx, work);
  });
}

export function patchWork(actor: Profile, workId: number, input: unknown) {
  dispatcher(actor);
  const patch = parse(change, input);
  return db.transaction(async tx => {
    const work = await lockedWork(tx, workId);
    await checkRevision(tx, work, patch.expectedRevision);
    if (patch.technicianId || patch.scheduledAt) {
      if (work.status !== "scheduled") throw new WorkflowError("INVALID_TRANSITION");
      const replacement = patch.technicianId === work.technicianId ? undefined : patch.technicianId;
      await checkAssignment(tx, work.system, replacement, patch.scheduledAt);
    }
    const publicTitle = patch.publicTitle === undefined ? work.publicTitle : patch.publicTitle;
    if (patch.outage && !publicTitle) throw new WorkflowError("INVALID_INPUT", "Вкажіть публічний заголовок.");
    const keepOutage = publicTitle && patch.outage === undefined;
    const [row] = await tx.update(works).set({
      technicianId: patch.technicianId, scheduledAt: patch.scheduledAt, publicTitle,
      outageFrom: keepOutage ? work.outageFrom : patch.outage?.from ?? null,
      outageTo: keepOutage ? work.outageTo : patch.outage?.to ?? null,
    }).where(eq(works.id, workId)).returning();
    const updated = found(row);
    if (work.technicianId !== updated.technicianId || +work.scheduledAt !== +updated.scheduledAt) {
      await record(tx, actor, updated, { type: "schedule", scheduledAt: updated.scheduledAt }, work);
    }
    if (work.publicTitle !== updated.publicTitle ||
      work.outageFrom?.getTime() !== updated.outageFrom?.getTime() ||
      work.outageTo?.getTime() !== updated.outageTo?.getTime()) {
      await record(tx, actor, updated, { type: "publish", publication: publication(updated) }, work);
    }
    return details(tx, updated);
  });
}

export function actOnWork(actor: Profile, workId: number, input: unknown) {
  const action = parse(actions, input);
  return db.transaction(async tx => {
    const work = await lockedWork(tx, workId);
    const status = nextStatus(work, actor, action);
    await checkRevision(tx, work, action.expectedRevision);
    const changes: Partial<Work> = { status };
    if (status === "completed") {
      const closed = await tx.update(requests).set({ contact: null, telegram: null }).where(eq(requests.workId, work.id)).returning({ id: requests.id });
      await tx.update(questions).set({ due: null }).where(inArray(questions.requestId, closed.map(r => r.id)));
    }
    if (action.type === "submit") changes.result = action.result;
    if (action.type === "request_revisit") changes.revisitReason = action.reason;
    if (action.type === "revisit") {
      changes.scheduledAt = action.scheduledAt;
      changes.result = null;
      changes.revisitReason = null;
      changes.outageFrom = null;
      changes.outageTo = null;
    }
    const updated = found((await tx.update(works).set(changes).where(eq(works.id, workId)).returning())[0]);
    await record(tx, actor, updated, {
      type: action.type,
      scheduledAt: action.type === "revisit" ? action.scheduledAt : null,
      note: action.type === "submit" ? action.result
        : action.type === "revisit" || action.type === "request_revisit" ? action.reason ?? work.revisitReason : null,
    });
    if (action.type === "revisit" && work.outageFrom) {
      await record(tx, actor, updated, { type: "publish", publication: publication(updated) }, work);
    }
    return { id: workId, status, result: updated.result, revisitReason: updated.revisitReason };
  });
}
