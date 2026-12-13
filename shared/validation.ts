import { and, eq } from "drizzle-orm";
import { z } from "zod";
import type { db } from "../db/client";
import { buildings, entrances } from "../db/schema";
import { systems, type Profile } from "./domain";
import { WorkflowError } from "./errors";

export type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
export const id = z.int().positive().max(2147483647);
export const pathId = z.string().regex(/^[1-9]\d*$/).transform(Number).pipe(id);
export const note = z.string().trim().min(1).max(2000);
export const target = {
  buildingId: id, system: z.enum(systems),
  entranceId: id.nullish(),
};

export function parse<T>(schema: z.ZodType<T>, input: unknown): T {
  const result = schema.safeParse(input);
  if (!result.success) throw new WorkflowError("INVALID_INPUT");
  return result.data;
}

export function dispatcher(user: Profile) {
  if (user.role !== "dispatcher") throw new WorkflowError("FORBIDDEN");
}

export function found<T>(row: T | undefined): T {
  if (!row) throw new WorkflowError("NOT_FOUND");
  return row;
}

// Drafts may still lack a building or system. Resolve the entrance again on submission.
export async function resolveEntrance(tx: Tx, fields: {
  buildingId?: number | null;
  entranceId?: number | null;
}) {
  const { buildingId, entranceId } = fields;
  if (buildingId && !(await tx.select({ id: buildings.id }).from(buildings)
    .where(eq(buildings.id, buildingId))).length) {
    throw new WorkflowError("INVALID_INPUT", "Виберіть наявний будинок.");
  }
  if (entranceId && (!buildingId || !(await tx.select({ id: entrances.id }).from(entrances)
    .where(and(eq(entrances.id, entranceId), eq(entrances.buildingId, buildingId)))).length)) {
    throw new WorkflowError("INVALID_INPUT", "Під’їзд не належить будинку.");
  }
  return entranceId ?? null;
}
