import { and, eq, getTableColumns, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "../../db/client";
import { users, buildings, entrances, works, requests } from "../../db/schema";
import { readRequests } from "../../shared/requests";
import { workRevision } from "../../shared/workflow";
import { systems, type Profile } from "../../shared/domain";
import { WorkflowError } from "../../shared/errors";
import { dispatcher, parse, found } from "../../shared/validation";
import { hashPassword } from "./password";

const person = {
  id: users.id,
  name: users.name,
  specialties: users.specialties,
  available: users.available,
};
const profile = z.strictObject({
  name: z.string().trim().min(1).max(100),
  specialties: z
    .array(z.enum(systems))
    .min(1)
    .max(systems.length)
    .refine((values) => new Set(values).size === values.length),
  available: z.boolean(),
});
const account = profile.extend({
  login: z.string().trim().min(1).max(64),
  password: z
    .string()
    .min(12)
    .max(128)
    .refine((v) => !!v.trim()),
});

export async function createTechnician(actor: Profile, body: unknown) {
  dispatcher(actor);
  const { password, ...data } = parse(account, body);
  const passwordHash = await hashPassword(password);
  const [created] = await db
    .insert(users)
    .values({ ...data, role: "technician", passwordHash })
    .onConflictDoNothing({ target: users.login })
    .returning(person);
  if (!created) throw new WorkflowError("LOGIN_TAKEN");
  return created;
}

export async function editTechnician(actor: Profile, id: number, body: unknown) {
  dispatcher(actor);
  const patch = parse(
    profile.partial().refine((p) => Object.keys(p).length > 0),
    body,
  );
  return found(
    (
      await db
        .update(users)
        .set(patch)
        .where(and(eq(users.id, id), eq(users.role, "technician")))
        .returning(person)
    )[0],
  );
}

// One consistent snapshot. Keep resident identifiers and credentials out of both roles.
export function workspace(actor: Profile) {
  const staff = actor.role === "dispatcher";
  return db.transaction(
    async (tx) => {
      const user = found(
        (
          await tx
            .select({
              ...person,
              role: users.role,
              linked: sql<boolean>`${users.telegramId} is not null`,
            })
            .from(users)
            .where(eq(users.id, actor.id))
        )[0],
      );
      const jobs = await tx
        .select({ ...getTableColumns(works), revision: workRevision })
        .from(works)
        .where(staff ? undefined : eq(works.technicianId, actor.id))
        .orderBy(works.scheduledAt, works.id);
      const items = await readRequests(
        staff
          ? undefined
          : inArray(
              requests.workId,
              jobs.map((j) => j.id),
            ),
        tx,
        actor.id,
      );
      const people = staff
        ? await tx
            .select(person)
            .from(users)
            .where(eq(users.role, "technician"))
            .orderBy(users.name, users.id)
        : [user];
      const homes = await tx.select().from(buildings).orderBy(buildings.id);
      const entries = await tx.select().from(entrances).orderBy(entrances.number);
      return { user, people, homes, entries, jobs, items };
    },
    { isolationLevel: "repeatable read", accessMode: "read only" },
  );
}
