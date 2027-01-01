import { buildApp } from "./app.js";

const port = Number(process.env.PORT ?? 3030);
const host = process.env.HOST ?? "127.0.0.1";
const app = buildApp({ logLevel: process.env.LOG_LEVEL ?? "info" });

try {
  await app.listen({ port, host });
} catch (err) {
  app.log.fatal({ err }, "server failed to start");
  process.exit(1);
}
