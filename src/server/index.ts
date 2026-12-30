import { networkInterfaces } from "node:os";
import { resolve } from "node:path";
import { startServer } from "./app";

const { env } = process;
const server = await startServer({
  port: Number(env.PORT ?? 8787),
  host: env.HOST,
  dataDir: resolve(env.DATA_DIR ?? "data"),
  staticDir: resolve(env.STATIC_DIR ?? "dist"),
  allowedOrigins: env.ALLOWED_ORIGINS?.split(",").map((origin) => origin.trim()),
});
console.log(`Listening on http://localhost:${server.port}`);
if (!env.HOST) {
  // What to type on a phone or another computer in the same network.
  for (const { family, internal, address } of Object.values(networkInterfaces()).flatMap((each) => each ?? [])) {
    if (family === "IPv4" && !internal) console.log(`             http://${address}:${server.port}`);
  }
}

let stopping = false;
async function stop() {
  if (stopping) return;
  stopping = true;
  await server.close();
  process.exit(0);
}
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
