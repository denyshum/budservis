import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";

function derive(password: string, salt: string) {
  return new Promise<Buffer>((resolve, reject) => {
    scrypt(password, salt, 64, { N: 131072, r: 8, p: 1, maxmem: 192 * 1024 ** 2 },
      (error, key) => error ? reject(error) : resolve(key));
  });
}

export async function hashPassword(password: string) {
  const salt = randomBytes(16).toString("hex");
  return `scrypt-v1:${salt}:${(await derive(password, salt)).toString("hex")}`;
}

export async function verifyPassword(password: string, stored?: string) {
  const [, salt, hash] = stored?.split(":") ?? [];
  const actual = await derive(password, salt || "missing-user");
  const expected = Buffer.from(hash || "", "hex");
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}
