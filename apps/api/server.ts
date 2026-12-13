import { closeStreams } from "./updates";
import { pool } from "../../db/client";
import { site as app } from "./site";

const server = app.listen(3000, "127.0.0.1", () => console.log("API http://127.0.0.1:3000/api/health"));
for (const signal of ["SIGINT", "SIGTERM"]) {
  process.once(signal, () => {
    closeStreams();
    server.close(() => void pool.end());
  });
}
