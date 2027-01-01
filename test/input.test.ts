import assert from "node:assert/strict";
import { test } from "node:test";
import { buildApp } from "../src/app.js";
import { normalize } from "../src/normalize.js";
import { parseProse } from "../src/prose.js";
import { morningOf, shiftEnd } from "../src/time.js";
import { sampleRequest } from "./helpers.js";

const post = (payload: unknown) =>
  buildApp({ logLevel: "silent" }).inject({
    method: "POST", url: "/handover",
    headers: { "content-type": "application/json" },
    payload: typeof payload === "string" ? payload : JSON.stringify(payload),
  });

test("rejects invalid input with 400", async () => {
  const base = sampleRequest("2026-05-30");
  const event = base.events[0]!;
  const bad: [string, unknown][] = [
    ["malformed JSON", "{ nope"],
    ["impossible date", { ...base, morningDate: "2026-02-30" }],
    ["wrong date format", { ...base, morningDate: "30/05/2026" }],
    ["impossible timestamp", { ...base, events: [{ ...event, timestamp: "2026-05-32T01:00:00+08:00" }] }],
    ["timestamp without offset", { ...base, events: [{ ...event, timestamp: "2026-05-30T01:00:00" }] }],
    ["events not an array", { ...base, events: {} }],
    ["numeric description", { ...base, events: [{ ...event, description: 5 }] }],
    ["proseText null", { ...base, proseText: null }],
    ["unknown timezone", { ...base, hotel: { ...base.hotel, timezone: "Mars/Base" } }],
    ["missing hotel", { events: [], proseText: "", morningDate: "2026-05-30" }],
    ["array body", []],
  ];
  for (const [name, payload] of bad) assert.equal((await post(payload)).statusCode, 400, name);
});

test("empty feed returns a warning, not an all-clear", async () => {
  const res = await post({ ...sampleRequest("2026-05-30"), events: [], proseText: "  \n" });
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.json(), {
    morningDate: "2026-05-30", items: [], sources: {}, warnings: ["No input received; verify the feed."],
  });
});

test("shift boundary is 07:00 in the hotel timezone", () => {
  assert.equal(morningOf(Date.parse("2026-05-29T23:00:00Z"), "+08:00"), "2026-05-30");
  assert.equal(morningOf(Date.parse("2026-05-29T23:00:01Z"), "+08:00"), "2026-05-31");
  assert.equal(shiftEnd("2026-05-30", "Asia/Singapore"), shiftEnd("2026-05-30", "+08:00"));
  // US clocks moved forward at 02:00 on 2026-03-08, so 07:00 is UTC-4.
  assert.equal(shiftEnd("2026-03-08", "America/New_York"), Date.parse("2026-03-08T11:00:00Z"));
});

test("later events never reach an earlier morning", () => {
  const ids = (date: string) => normalize(sampleRequest(date)).entries.map((e) => e.id);
  const may29 = ids("2026-05-29");
  // evt_0014 sits among 29 May events in the file but happened on 30 May.
  for (const id of ["evt_0014", "evt_0018", "evt_0019", "evt_0026"]) assert.ok(!may29.includes(id), id);
  assert.ok(may29.includes("evt_0024"));
  assert.equal(ids("2026-05-30").filter((id) => id.startsWith("evt_")).length, 26);
  assert.ok(!ids("2026-05-27").some((id) => id.startsWith("prose_")));
});

test("prose excerpts are verbatim and dated, with LF and CRLF", () => {
  const { proseText } = sampleRequest("2026-05-30");
  for (const text of [proseText.replace(/\r\n/g, "\n"), proseText.replace(/\r?\n/g, "\r\n")]) {
    const { entries, warnings } = parseProse(text, "2026-05-30");
    assert.deepEqual(warnings, []);
    assert.equal(entries.length, 11);
    for (const e of entries) {
      assert.ok(text.includes(e.text));
      assert.equal(e.morning, "2026-05-28");
    }
  }
});

test("prose headings in other layouts and languages", () => {
  const morning = (heading: string) => parseProse(`${heading}\n- x`, "2026-05-30").entries[0]?.morning;
  assert.equal(morning("## Malam Rabu 27 Mei 2026"), "2026-05-28");
  assert.equal(morning("5月27日 夜班"), "2026-05-28");
  assert.equal(morning("## Night of 2026-05-27"), "2026-05-28");
  assert.equal(morning("## Night of 31 Dec → morning 1 Jan 2026"), "2026-01-01");
  assert.equal(morning("## Morning of May 28"), "2026-05-28");
  const remark = parseProse("## Night of 27 May\nRoom 5 tap dripping since the night of 20 May", "2026-05-30");
  assert.equal(remark.entries.length, 1);
});

test("undated or inconsistent prose is kept and flagged", () => {
  const undated = parseProse("Room 5 tap leaking", "2026-05-30");
  assert.equal(undated.entries[0]?.morning, null);
  assert.match(undated.warnings[0]!, /no usable date/);
  assert.match(parseProse("## Night of Mon 27 May\n- x", "2026-05-30").warnings[0]!, /Weekday and date disagree/);
});

test("duplicate event IDs are never silently merged", () => {
  const req = sampleRequest("2026-05-30");
  const first = req.events[0]!;
  req.events = [first, { ...first }, { ...first, description: "Different" }];
  const { entries, warnings } = normalize({ ...req, proseText: "" });
  assert.deepEqual(entries.map((e) => e.id), ["evt_0001", "evt_0001#2"]);
  assert.equal(warnings.length, 2);
});
