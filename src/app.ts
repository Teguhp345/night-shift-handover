import Fastify, { type FastifyInstance } from "fastify";
import { createHandover } from "./handover.js";
import { requestSchema } from "./schema.js";

const BODY_LIMIT = 2 * 1024 * 1024;

export function buildApp(options: { logLevel?: string } = {}): FastifyInstance {
  const app = Fastify({ bodyLimit: BODY_LIMIT, logger: { level: options.logLevel ?? "info" } });

  app.setErrorHandler((error: Error & { statusCode?: number; code?: string }, request, reply) => {
    const status = error.statusCode && error.statusCode >= 400 && error.statusCode < 500 ? error.statusCode : 500;
    request.log[status === 500 ? "error" : "warn"](
      { stage: "request", reason: error.code ?? error.name, ...(status === 500 ? { err: error } : {}) },
      "request failed",
    );
    return reply.code(status).send({
      error: status === 500 ? "generation_failed" : "invalid_request",
      message: status === 500 ? "The handover could not be generated. Nothing was confirmed as clear." : error.message,
      requestId: request.id,
    });
  });

  app.get("/health", async () => ({ status: "ok" }));

  app.post("/handover", async (request, reply) => {
    const parsed = requestSchema.safeParse(request.body);
    if (!parsed.success) {
      const details = parsed.error.issues.map((i) => ({ path: i.path.join("."), message: i.message }));
      request.log.warn({ stage: "validate", details: details.slice(0, 20) }, "request rejected");
      return reply.code(400).send({
        error: "invalid_request", message: "The request body is not valid.",
        details: details.slice(0, 20), requestId: request.id,
      });
    }
    const input = parsed.data;
    const result = createHandover(input);
    // One line per handover: which hotel, which night, and why each item was classified as it was.
    request.log.info({
      stage: "handover", hotelId: input.hotel.id, morningDate: input.morningDate,
      entries: result.entries, excludedAfterCutoff: result.excluded,
      warnings: result.handover.warnings.length, notShown: result.handover.notShown, decisions: result.decisions,
    }, "handover generated");
    return result.handover;
  });

  return app;
}
