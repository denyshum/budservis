import { createHash, randomBytes } from "node:crypto";
import { and, asc, eq, gt } from "drizzle-orm";
import { db } from "../db/client";
import { buildings, linkCodes, users, works } from "../db/schema";
import type { Profile } from "./domain";
import { WorkflowError } from "./errors";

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
  return db.transaction(async tx => {
    const [account] = await tx.select({ telegramId: users.telegramId }).from(users)
      .where(and(eq(users.id, userId), eq(users.role, "technician"))).for("update");
    if (!account) throw new WorkflowError("FORBIDDEN");
    if (account.telegramId) throw new WorkflowError("ALREADY_LINKED");
    const code = randomBytes(16).toString("hex");
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000);
    const record = { codeHash: digest(code), expiresAt };
    await tx.insert(linkCodes).values({ userId, ...record })
      .onConflictDoUpdate({ target: linkCodes.userId, set: record });
    return { code, expiresAt };
  });
}

export async function linkTelegram(code: string, telegramId: string) {
  if (!/^[a-f0-9]{32}$/.test(code)) return false;
  return db.transaction(async tx => {
    const codeHash = digest(code);
    const [record] = await tx.select({ userId: linkCodes.userId }).from(linkCodes)
      .where(eq(linkCodes.codeHash, codeHash));
    if (!record) return false;
    const [account] = await tx.select({ telegramId: users.telegramId }).from(users)
      .where(and(eq(users.id, record.userId), eq(users.role, "technician"))).for("update");
    if (!account || account.telegramId) return false;
    const [consumed] = await tx.delete(linkCodes)
      .where(and(eq(linkCodes.userId, record.userId), eq(linkCodes.codeHash, codeHash),
        gt(linkCodes.expiresAt, new Date())))
      .returning({ userId: linkCodes.userId });
    if (!consumed) return false;
    await tx.update(users).set({ telegramId }).where(eq(users.id, record.userId));
    return true;
  });
}

export async function findTechnician(telegramId: string) {
  const [user] = await db.select({ id: users.id, role: users.role, name: users.name })
    .from(users).where(and(eq(users.role, "technician"), eq(users.telegramId, telegramId)));
  return user;
}
