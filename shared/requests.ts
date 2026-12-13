import { and, desc, eq, getTableColumns, isNull, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { db } from "../db/client";
import { buildings, drafts, entrances, questions, requests, residentLocations, works } from "../db/schema";
import { type Profile, reportSteps } from "./domain";
import { WorkflowError } from "./errors";
import { dispatcher, found, id, note, parse, resolveEntrance, target, type Tx } from "./validation";

const telegram = z.string().regex(/^[1-9]\d{0,18}$/);
const locationInput = z.strictObject({ buildingId: id, entranceId: id.nullable() });
const contact = z.string().regex(/^\+[1-9]\d{7,14}$/).nullable();
const identity = z.object({name: z.string().trim().min(1).max(256), username: z.string().regex(/^[A-Za-z0-9_]{1,32}$/).nullable()});
const draftInput = z.strictObject({
  ...target, buildingId: id.nullable(), system: target.system.nullable(), description: note.nullable(), contact,
  step: z.enum(reportSteps).nullable(),
}).partial();
const { residentTelegramId: owner, ...draftFields } = getTableColumns(drafts);
const { residentTelegramId: sender, ...requestFields } = getTableColumns(requests);
const { residentTelegramId: resident, ...locationFields } = getTableColumns(residentLocations);

export function listBuildings() {
  return db.select().from(buildings).orderBy(buildings.id);
}

export async function buildingEntrances(buildingId: number) {
  parse(id, buildingId);
  found((await db.select().from(buildings).where(eq(buildings.id, buildingId)))[0]);
  return {
    entrances: await db.select({ id: entrances.id, number: entrances.number }).from(entrances)
      .where(eq(entrances.buildingId, buildingId)).orderBy(entrances.number),
  };
}

export async function residentLocation(tg: string) {
  const [location] = await db.select(locationFields).from(residentLocations).where(eq(resident, parse(telegram, tg)));
  return location ?? null;
}

export function saveResidentLocation(tg: string, input: unknown) {
  const residentTelegramId = parse(telegram, tg);
  const fields = parse(locationInput, input);
  return db.transaction(async tx => {
    await resolveEntrance(tx, fields);
    await tx.insert(residentLocations).values({ residentTelegramId, ...fields })
      .onConflictDoUpdate({ target: resident, set: fields });
  });
}

export async function createDraft(tg: string, input: unknown = {}) {
  const residentTelegramId = parse(telegram, tg);
  const fields = parse(draftInput, input);
  return db.transaction(async tx => {
    const entranceId = await resolveEntrance(tx, fields);
    const [draft] = await tx.insert(drafts).values({ ...fields, entranceId, residentTelegramId })
      .onConflictDoNothing({ target: owner }).returning(draftFields);
    if (!draft) throw new WorkflowError("DRAFT_EXISTS");
    return draft;
  });
}

function draftOwner(tg: string, draftId?: number) {
  return and(eq(owner, parse(telegram, tg)), draftId === undefined ? undefined : eq(drafts.id, parse(id, draftId)));
}

export async function getDraft(tg: string, draftId?: number) {
  const [draft] = await db.select(draftFields).from(drafts).where(draftOwner(tg, draftId));
  return draft ?? null;
}

async function lockedDraft(tx: Tx, tg: string, draftId?: number, expectedUpdatedAt?: number) {
  const [row] = await tx.select(draftFields).from(drafts)
    .where(draftOwner(tg, draftId)).for("update");
  const draft = found(row);
  if (expectedUpdatedAt !== undefined && +draft.updatedAt !== expectedUpdatedAt) {
    throw new WorkflowError("INVALID_TRANSITION", "Чернетку вже оновлено. Перевірте актуальні дані в «Моїх заявках».");
  }
  return draft;
}

export async function updateDraft(tg: string, input: unknown, draftId?: number) {
  const patch = parse(draftInput.refine(value => Object.keys(value).length > 0), input);
  return db.transaction(async tx => {
    const draft = await lockedDraft(tx, tg, draftId);
    const entranceId = await resolveEntrance(tx, { ...draft, ...patch });
    const updatedAt = new Date(Math.max(Date.now(), +draft.updatedAt + 1));
    const [updated] = await tx.update(drafts).set({ ...patch, entranceId, updatedAt })
      .where(eq(drafts.id, draft.id)).returning(draftFields);
    return found(updated);
  });
}

export function deleteDraft(tg: string, draftId?: number, expectedUpdatedAt?: number) {
  return db.transaction(async tx => {
    const draft = await lockedDraft(tx, tg, draftId, expectedUpdatedAt);
    await tx.delete(drafts).where(eq(drafts.id, draft.id));
  });
}

export function submitDraft(tg: string, draftId?: number, profile?: z.infer<typeof identity>, expectedUpdatedAt?: number) {
  return db.transaction(async tx => {
    const draft = await lockedDraft(tx, tg, draftId, expectedUpdatedAt);
    const fields = parse(z.object({ ...target, description: note, contact }), draft);
    const entranceId = await resolveEntrance(tx, fields);
    const [request] = await tx.insert(requests)
      .values({ ...fields, entranceId, residentTelegramId: tg, telegram: profile && parse(identity, profile) }).returning(requestFields);
    await tx.delete(drafts).where(eq(drafts.id, draft.id));
    return { ...found(request), clarification: null, status: "submitted" as const, scheduledAt: null };
  });
}

export async function readRequests(where?: SQL, connection: typeof db | Tx = db, viewer?: number) {
  const rows = await connection.select({
    ...requestFields, status: works.status, scheduledAt: works.scheduledAt,
    clarification: { id: questions.id, unread: sql<boolean>`(${questions.answer} is not null and not (${viewer ?? 0}::integer = any(${questions.seenBy}))) and ${!!viewer}`, author: questions.author, history: questions.history, question: questions.question, answer: questions.answer, failed: questions.failed, due: questions.due },
  }).from(requests)
    .leftJoin(questions, eq(questions.requestId, requests.id))
    .leftJoin(works, eq(works.id, requests.workId)).where(where)
    .orderBy(desc(requests.createdAt), desc(requests.id));
  return rows.map(row => ({
    ...row,
    status: row.status ?? "submitted" as const,
    scheduledAt: row.status === "revisit_requested" ? null : row.scheduledAt,
  }));
}

export function residentRequests(tg: string) {
  return readRequests(eq(sender, parse(telegram, tg)));
}

export async function residentRequest(tg: string, requestId: number) {
  return found((await readRequests(and(eq(sender, parse(telegram, tg)), eq(requests.id, parse(id, requestId)))))[0]);
}

export function staffRequests(user: Profile, unassigned: boolean) {
  dispatcher(user);
  return readRequests(unassigned ? isNull(requests.workId) : undefined);
}

export async function staffRequest(user: Profile, requestId: number) {
  dispatcher(user);
  return found((await readRequests(eq(requests.id, parse(id, requestId))))[0]);
}
