import { createHash, randomBytes } from "node:crypto";
import { and, asc, eq, gt, isNull } from "drizzle-orm";
import { db } from "../db/client";
import { buildings, linkCodes, users, works } from "../db/schema";
import type { Profile } from "./domain";

export function staffWorks(user: Profile) {
  return db.select({
    id: works.id, title: works.title, status: works.status, system: works.system,
    scheduledAt: works.scheduledAt, address: buildings.address, technician: users.name,
  }).from(works)
    .innerJoin(users, eq(works.technicianId, users.id))
    .innerJoin(buildings, eq(works.buildingId, buildings.id))
    .where(user.role === "technician" ? eq(works.technicianId, user.id) : undefined)
    .orderBy(asc(works.scheduledAt), asc(works.id));
}

const digest = (code: string) => createHash("sha256").update(code).digest("hex");

export async function issueLinkCode(userId: number) {
  const code = randomBytes(16).toString("hex");
  const expiresAt = new Date(Date.now() + 10 * 60 * 1000);
  const record = { codeHash: digest(code), expiresAt };
  await db.insert(linkCodes).values({ userId, ...record })
    .onConflictDoUpdate({ target: linkCodes.userId, set: record });
  return { code, expiresAt };
}

export async function linkTelegram(code: string, telegramId: string) {
  if (!/^[a-f0-9]{32}$/.test(code)) return false;
  return db.transaction(async tx => {
    const [record] = await tx.delete(linkCodes)
      .where(and(eq(linkCodes.codeHash, digest(code)), gt(linkCodes.expiresAt, new Date())))
      .returning({ userId: linkCodes.userId });
    if (!record) return false;
    const linked = await tx.update(users).set({ telegramId })
      .where(and(eq(users.id, record.userId), eq(users.role, "technician"), isNull(users.telegramId)))
      .returning({ id: users.id });
    return linked.length === 1;
  });
}

export async function findTechnician(telegramId: string) {
  const [user] = await db.select({ id: users.id, role: users.role, name: users.name })
    .from(users).where(and(eq(users.role, "technician"), eq(users.telegramId, telegramId)));
  return user;
}
