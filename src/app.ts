import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import Fastify, { type FastifyInstance, type FastifyRequest } from "fastify";
import { createHandover } from "./handover.js";
import { normalize } from "./normalize.js";
import { requestSchema } from "./schema.js";

const BODY_LIMIT = 2 * 1024 * 1024;
// Compiled files live in dist/src, two levels below the repository root.
const ROOT = new URL("../../", import.meta.url);
const read = (path: string) => readFileSync(new URL(path, ROOT), "utf8");

interface Options {
  logLevel?: string;
  /** Replaced in tests to check how failures are reported. */
  generate?: typeof createHandover;
}

/** Hotel and night for log lines, also when the body failed validation. */
function logContext(request: FastifyRequest) {
  const body = request.body as { hotel?: { id?: unknown }; morningDate?: unknown } | null | undefined;
  const short = (v: unknown) => (typeof v === "string" ? v.slice(0, 64) : null);
  return { hotelId: short(body?.hotel?.id), morningDate: short(body?.morningDate) };
}

export function buildApp(options: Options = {}): FastifyInstance {
  const generate = options.generate ?? createHandover;
  const app = Fastify({
    bodyLimit: BODY_LIMIT,
    logger: { level: options.logLevel ?? "info" },
    genReqId: () => randomUUID(),
  });

  app.addHook("onSend", async (request, reply) => {
    reply.headers({
      "x-request-id": request.id,
      "x-content-type-options": "nosniff",
      "cache-control": "no-store",
      "content-security-policy": "default-src 'self'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'",
    });
  });

  app.setErrorHandler((error: Error & { statusCode?: number; code?: string }, request, reply) => {
    const clientError = error.statusCode !== undefined && error.statusCode >= 400 && error.statusCode < 500;
    if (clientError) {
      request.log.warn({ stage: "request", reason: error.code ?? error.name }, "request rejected");
      return reply.code(error.statusCode!).send({ error: "invalid_request", message: error.message, requestId: request.id });
    }
    request.log.error({ stage: "generate", ...logContext(request), reason: error.message, err: error }, "handover failed");
    return reply.code(500).send({
      error: "generation_failed",
      message: "The handover could not be generated. Do not treat the night as clear.",
      requestId: request.id,
    });
  });

  const pages: [string, string, string][] = [
    ["/", "public/index.html", "text/html; charset=utf-8"],
    ["/app.js", "public/app.js", "text/javascript; charset=utf-8"],
    ["/style.css", "public/style.css", "text/css; charset=utf-8"],
  ];
  for (const [url, file, type] of pages) {
    const content = read(file);
    app.get(url, async (_request, reply) => reply.type(type).send(content));
  }

  app.get("/health", async () => ({ status: "ok" }));

  // The browser view loads this feed, then sends it to POST /handover like any other client.
  const sample = JSON.parse(read("data/events.json"));
  const proseText = read("data/night-logs.md");
  const lastDay = sample.events.map((e: { timestamp: string }) => e.timestamp.slice(0, 10)).sort().at(-1);
  const all = normalize({ hotel: sample.hotel, events: sample.events, proseText, morningDate: lastDay }).entries;
  const mornings = [...new Set(all.map((e) => e.morning).filter(Boolean))].sort();
  app.get("/sample", async () => ({ hotel: sample.hotel, events: sample.events, proseText, mornings }));

  app.post("/handover", async (request, reply) => {
    const parsed = requestSchema.safeParse(request.body);
    if (!parsed.success) {
      const details = parsed.error.issues.slice(0, 20).map((i) => ({ path: i.path.join("."), message: i.message }));
      request.log.warn({ stage: "validate", ...logContext(request), details }, "request rejected");
      return reply.code(400).send({
        error: "invalid_request", message: "The request body is not valid.", details, requestId: request.id,
      });
    }
    const input = parsed.data;
    const started = performance.now();
    const result = generate(input);
    // One line per handover: which hotel, which night, and why each item was classified as it was.
    request.log.info({
      stage: "handover", ...logContext(request), durationMs: Math.round(performance.now() - started),
      entries: result.entries, excludedAfterCutoff: result.excluded,
      warnings: result.handover.warnings.length, notShown: result.handover.notShown, decisions: result.decisions,
    }, "handover generated");
    return result.handover;
  });

  return app;
}
