import assert from "node:assert/strict";
import { test } from "node:test";
import { buildApp } from "../src/app.js";
import { sampleRequest } from "./helpers.js";

test("a generation failure returns 500 and never looks like an empty handover", async () => {
  const app = buildApp({ logLevel: "silent", generate: () => { throw new Error("quoted text is not in the cited source"); } });
  const res = await app.inject({ method: "POST", url: "/handover", payload: sampleRequest("2026-05-30") });
  assert.equal(res.statusCode, 500);
  const body = res.json();
  assert.equal(body.error, "generation_failed");
  assert.equal(body.items, undefined);
  assert.equal(body.requestId, res.headers["x-request-id"]);
});

test("serves the browser view and the sample feed", async () => {
  const app = buildApp({ logLevel: "silent" });
  for (const url of ["/", "/app.js", "/style.css"]) assert.equal((await app.inject(url)).statusCode, 200, url);
  const sample = (await app.inject("/sample")).json();
  assert.deepEqual(sample.mornings, ["2026-05-26", "2026-05-27", "2026-05-28", "2026-05-29", "2026-05-30"]);
});

test("the page never writes HTML from data", async () => {
  const script = (await buildApp({ logLevel: "silent" }).inject("/app.js")).body;
  assert.doesNotMatch(script, /innerHTML|outerHTML|insertAdjacentHTML|document\.write/);
});

test("a very long log entry does not block the server", async () => {
  const payload = { ...sampleRequest("2026-05-30"), events: [], proseText: "room 101, fixed ".repeat(20_000) };
  const started = performance.now();
  const res = await buildApp({ logLevel: "silent" }).inject({ method: "POST", url: "/handover", payload });
  assert.equal(res.statusCode, 200);
  assert.ok(performance.now() - started < 3000);
});
