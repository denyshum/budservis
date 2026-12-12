import { and, asc, eq, isNotNull } from "drizzle-orm";
import { db } from "../db/client";
import { entrances, works } from "../db/schema";
import { id, parse } from "./validation";

export async function listPublicWorks(buildingId: number) {
  const rows = await db.select({
    id: works.id, title: works.publicTitle, system: works.system, entrance: entrances.number,
    status: works.status, scheduledAt: works.scheduledAt, from: works.outageFrom, to: works.outageTo,
  }).from(works).leftJoin(entrances, eq(works.entranceId, entrances.id))
    .where(and(eq(works.buildingId, parse(id, buildingId)), isNotNull(works.publicTitle)))
    .orderBy(asc(works.scheduledAt), asc(works.id));
  return rows.map(({ from, to, ...work }) => ({ ...work, outage: from && to ? { from, to } : null }));
}
