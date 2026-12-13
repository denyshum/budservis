import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { eq } from "drizzle-orm";
import { db, pool } from "../db/client";
import { users } from "../db/schema";
import { createBot } from "../apps/bot/bot";
import { hashPassword } from "../apps/api/password";
import { site } from "../apps/api/site";
import type { StaffWork } from "../shared/domain";

assert.match(process.env.POSTGRES_DB ?? "", /^budservis_test_[a-f0-9]{20}$/);
const server = site.listen(0, "127.0.0.1");
await once(server, "listening");
const address = server.address();
assert.ok(address && typeof address !== "string");
const root = "http://127.0.0.1:" + address.port;
let cookie = "";
async function call(path: string, status: number, data?: unknown) {
  const response = await fetch(root + "/api/" + path, {
    headers: { cookie, "Content-Type": "application/json" },
    method: data === undefined ? "GET" : "POST", body: JSON.stringify(data),
  });
  assert.equal(response.status, status, path + " HTTP " + response.status);
  if (path === "auth/login" && status === 200) {
    const header = response.headers.get("set-cookie") ?? "";
    assert.match(header, /HttpOnly/i);
    assert.match(header, /SameSite=Strict/i);
    cookie = header.split(";")[0]!;
  }
  return status === 204 ? null : response.json();
}

async function testBot() {
  const login = randomUUID();
  const password = randomUUID();
  const [account] = await db.insert(users).values({
    name: "Тест", login, role: "technician", passwordHash: await hashPassword(password),
  }).returning({ id: users.id });
  assert.ok(account);
  try {
    await call("auth/login", 200, { login, password });
    const { code } = await call("auth/telegram-code", 201, {});
    const bot = createBot("1:offline");
    bot.botInfo = { id: 1, username: "test_bot", first_name: "Тест", is_bot: true } as typeof bot.botInfo;
    const replies: string[] = [];
    bot.api.config.use(async (_prev, method, payload) => {
      assert.equal(method, "sendMessage");
      if ("text" in payload) replies.push(String(payload.text));
      // The test only consumes outgoing text, not Telegram's generic method result.
      return { ok: true, result: { message_id: replies.length } as never };
    });
    const id = 8000000000000 + account.id;
    async function send(text: string) {
      const count = replies.length;
      await bot.handleUpdate({ update_id: count + 1, message: {
        message_id: count + 1, date: 1, chat: { id, type: "private", first_name: "Тест" },
        from: { id, is_bot: false, first_name: "Тест" }, text,
        entities: [{ type: "bot_command", offset: 0, length: text.split(" ")[0]!.length }],
      } });
      assert.equal(replies.length, count + 1);
      return replies[count]!;
    }
    assert.match(await send("/works"), /Скопіюйте команду/);
    assert.match(await send("/link " + code), /Профіль прив’язано/);
    assert.match(await send("/link " + code), /недійсний/);
    assert.match(await send("/works"), /Призначених робіт немає/);
    await call("auth/telegram-code", 409, {});
    await call("auth/logout", 204, {});
  } finally {
    await db.delete(users).where(eq(users.login, login));
  }
}

try {
  assert.match(await (await fetch(root)).text(), /Будсервіс/);
  assert.equal((await call("health", 200)).status, "ok");
  assert.equal((await call("public/buildings", 200)).items.length, 3);
  await call("public/works", 400);
  const [item] = (await call("public/works?buildingId=1", 200)).items;
  assert.deepEqual(Object.keys(item).sort(), ["entrance", "id", "outage", "scheduledAt", "status", "system", "title"]);
  assert.ok(item.outage.from && item.outage.to);
  assert.deepEqual((await call("public/works?buildingId=3", 200)).items, []);
  await call("works", 401);
  await call("auth/login", 401, { login: "dispatcher", password: "invalid" });
  for (const [login, ids] of Object.entries({ dispatcher: [3, 2, 1], master1: [3, 1], master2: [2] })) {
    const { user } = await call("auth/login", 200, { login, password: process.env.DEMO_PASSWORD });
    assert.deepEqual((await call("auth/me", 200)).user, user);
    assert.deepEqual((await call("works", 200)).items.map((w: StaffWork) => w.id), ids);
    if (login === "dispatcher") await call("auth/telegram-code", 403, {});
    await call("auth/logout", 204, {});
    await call("auth/me", 401); // Replay of the revoked cookie.
  }
  await testBot();
  console.log("OK · Зібраний веб, API, PostgreSQL, три профілі, права, сесії та grammY без мережі Telegram.");
} finally {
  server.close();
  server.closeAllConnections();
  await pool.end();
}
