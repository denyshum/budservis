import type { Request, Response } from "express";
import type { PoolClient } from "pg";
import { pool } from "../../db/client";

// One PostgreSQL listener shared by active tabs. Events never carry customer data.
const tabs = new Set<Response>();
let listener: PoolClient | undefined;
let starting = false;
let closing = false;
function stopListener() {
  const current = listener;
  listener = undefined;
  current?.release(true);
}
function disconnect() {
  stopListener();
  for (const res of tabs) res.end();
  tabs.clear();
}
function signal() {
  for (const res of tabs) res.write("data: refresh\n\n");
}
async function listen() {
  if (listener || starting || closing) return;
  starting = true;
  try {
    const client = await pool.connect();
    if (closing || !tabs.size) {
      client.release();
      return;
    }
    listener = client;
    client.on("error", () => {
      if (listener === client) disconnect();
    });
    client.on("notification", signal);
    await client.query("LISTEN budservis_workspace");
    if (!tabs.size) stopListener();
    else signal();
  } catch {
    disconnect();
  } finally {
    starting = false;
  }
}

export function subscribe(_req: Request, res: Response) {
  if (closing) {
    res.sendStatus(503);
    return;
  }
  res.set({
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-store, no-transform",
    "X-Accel-Buffering": "no",
  });
  res.flushHeaders();
  res.write("retry: 2500\n\n");
  tabs.add(res);
  const ping = setInterval(() => res.write(": heartbeat\n\n"), 15000);
  // Reconnect periodically so expired sessions must authenticate again.
  const expiry = setTimeout(() => res.end(), 5 * 60_000);
  res.on("close", () => {
    clearInterval(ping);
    clearTimeout(expiry);
    tabs.delete(res);
    if (!tabs.size && !starting) stopListener();
  });
  if (listener && !starting) res.write("data: refresh\n\n");
  else void listen();
}
export function closeStreams() {
  closing = true;
  disconnect();
}
