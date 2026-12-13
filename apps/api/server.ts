import { z } from "zod";
import { closeStreams } from "./updates";
import { pool } from "../../db/client";
import { site as app } from "./site";

const port = z.coerce.number().int().min(1).max(65535).parse(process.env.PORT ?? 3000);
const host = process.env.HOST ?? "127.0.0.1";
const server = app.listen(port, host, () => console.log(`Будсервіс слухає ${host}:${port}.`));

let stopping = false;
function shutdown() {
  if (stopping) return;
  stopping = true;
  closeStreams();
  // Let active requests finish, with a bound for a stalled connection.
  const deadline = setTimeout(() => server.closeAllConnections(), 10_000).unref();
  server.close(async () => {
    clearTimeout(deadline);
    try {
      await pool.end();
    } catch {
      process.exitCode = 1;
    }
  });
}

process.once("SIGINT", shutdown);
process.once("SIGTERM", shutdown);
