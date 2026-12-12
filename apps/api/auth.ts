import { createHash, randomBytes } from "node:crypto";
import { parse, serialize } from "cookie";
import { and, eq, gt, lte } from "drizzle-orm";
import type { Request, Response, NextFunction } from "express";
import { z } from "zod";
import { db } from "../../db/client";
import { sessions, users } from "../../db/schema";
import type { Profile } from "../../shared/domain";
import { verifyPassword } from "./password";

const ttl = 8 * 3600;
const cookieName = "budservis_sid";
const profile = { id: users.id, name: users.name, role: users.role };

export function fail(res: Response, status: number, code: string, message: string) {
  return res.status(status).json({ error: { code, message } });
}

function cookie(token: string, maxAge: number) {
  return serialize(cookieName, token, {
    httpOnly: true, sameSite: "strict", path: "/api", maxAge,
    secure: process.env.NODE_ENV === "production",
  });
}

function tokenHash(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

function currentHash(req: Request) {
  return tokenHash(parse(req.headers.cookie ?? "")[cookieName] ?? "");
}

const credentials = z.strictObject({
  login: z.string().trim().min(1).max(64),
  password: z.string().min(1).max(128),
});

export async function login(req: Request, res: Response) {
  const body = credentials.safeParse(req.body);
  if (!body.success) return fail(res, 400, "INVALID_INPUT", "Перевірте логін і пароль.");
  const [user] = await db.select({ ...profile, hash: users.passwordHash }).from(users)
    .where(eq(users.login, body.data.login));
  if (!await verifyPassword(body.data.password, user?.hash) || !user) {
    return fail(res, 401, "INVALID_CREDENTIALS", "Неправильний логін або пароль.");
  }
  const token = randomBytes(32).toString("hex");
  await db.transaction(async tx => {
    await tx.delete(sessions).where(lte(sessions.expiresAt, new Date()));
    await tx.delete(sessions).where(eq(sessions.tokenHash, currentHash(req)));
    await tx.insert(sessions).values({
      tokenHash: tokenHash(token), userId: user.id, expiresAt: new Date(Date.now() + ttl * 1000),
    });
  });
  res.set("Set-Cookie", cookie(token, ttl));
  res.json({ user: { id: user.id, name: user.name, role: user.role } });
}

export async function logout(req: Request, res: Response) {
  await db.delete(sessions).where(eq(sessions.tokenHash, currentHash(req)));
  res.set("Set-Cookie", cookie("", 0)).sendStatus(204);
}

export async function authenticate(req: Request, res: Response, next: NextFunction) {
  const [user] = await db.select(profile).from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(and(eq(sessions.tokenHash, currentHash(req)), gt(sessions.expiresAt, new Date())));
  if (!user) return fail(res, 401, "UNAUTHORIZED", "Увійдіть у кабінет.");
  res.locals.user = user satisfies Profile;
  next();
}
