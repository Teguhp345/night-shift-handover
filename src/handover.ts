import { findFacts, findRooms } from "./extract.js";
import { LANGUAGE_NAME } from "./language.js";
import { normalize, type Entry } from "./normalize.js";
import type { HandoverRequest } from "./schema.js";
import { addDays, localTime, shiftEnd } from "./time.js";
import { buildThreads, isChatter, keySentences, readEntry, type Reading, type Thread } from "./threads.js";
import { CHECK_IN, GLOSSARY } from "./topics.js";
import type { Handover, HandoverItem, Priority, Source, State } from "./types.js";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WEEKDAYS = ["sunday|minggu|周日|星期天", "monday|senin|周一|星期一", "tuesday|selasa|周二|星期二", "wednesday|rabu|周三|星期三", "thursday|kamis|周四|星期四", "friday|jumat|周五|星期五", "saturday|sabtu|周六|星期六"];
const URGENT = /\burgent|\bemergency\b|\basap\b|\bimmediately\b|\bfirst thing\b|\bfire\b|\bsmoke\b|\bpolice\b|\bcollapsed\b|\bunconscious\b|\btrapped\b|\bsegera\b|\bdarurat\b|尽快|紧急|马上/i;
const LOW = /daytime problem|not urgent|no rush|for awareness|for info(rmation)? only|\bfyi\b|tidak mendesak|不急/i;
const DEPARTURE = /check(s|ing)?[- ]?out|\bleav(es?|ing)\b|\bdepart|\bflight\b|\bpulang\b|退房|飞机|航班/i;
const TOMORROW = /\btomorrow\b|\bbesok\b|明天|明早/i;
const PRIORITY_ORDER: Record<Priority, number> = { act: 0, pending: 1, fyi: 2 };
const STAFF_ONLY_TOPICS = new Set(["aircon", "leak", "scanner", "equipment", "system"]);

const day = (iso: string) => `${Number(iso.slice(8, 10))} ${MONTHS[Number(iso.slice(5, 7)) - 1]}`;
const list = (values: string[]) => values.length < 2 ? values.join("") : `${values.slice(0, -1).join(", ")} and ${values.at(-1)}`;

export class GroundingError extends Error {}

export interface Decision { topic: string; state: State; priority: Priority; refs: string[]; flags: number }
export interface HandoverResult { handover: Handover; decisions: Decision[]; excluded: number; entries: number }

export function createHandover(req: HandoverRequest): HandoverResult {
  const tz = req.hotel.timezone;
  const morning = req.morningDate;
  const { entries, warnings, excluded } = normalize(req);
  const handover: Handover = { morningDate: morning, items: [], sources: {}, warnings, notShown: [] };

  if (req.events.length === 0 && req.proseText.trim() === "") {
    warnings.push("No input received; verify the feed.");
    return { handover, decisions: [], excluded, entries: 0 };
  }
  const nights = new Set(entries.map((e) => e.morning).filter((m): m is string => m !== null));
  const firstNight = [...nights].sort()[0];
  if (entries.length === 0) {
    warnings.push(`No entries exist up to 07:00 on ${morning}; verify the feed and the selected date.`);
  } else if (!nights.has(morning)) {
    warnings.push(`No entries were logged for the night ending ${morning}; verify the feed. Older issues are still listed.`);
  }
  // A silent night in the middle of the history may hide a resolution. Long gaps are summarized.
  if (firstNight) {
    const missing: string[] = [];
    for (let d = addDays(firstNight, 1); d < morning && missing.length <= 366; d = addDays(d, 1)) if (!nights.has(d)) missing.push(d);
    if (missing.length > 0) {
      warnings.push(missing.length <= 3
        ? `No entries for the night ending ${missing.join(", ")}; updates may be missing.`
        : `No entries for ${missing.length > 366 ? "more than 366" : missing.length} nights between ${firstNight} and ${morning}; updates may be missing.`);
    }
  }

  const readings: Reading[] = [];
  for (const entry of entries) {
    if (isChatter(entry)) handover.notShown.push({ id: entry.id, reason: "Greeting or introduction" });
    else readings.push(...readEntry(entry));
  }
  const context = { tz, morning, readings };
  const ranked: { item: HandoverItem; rank: number }[] = [];
  const listed = new Set<string>();
  const hidden: { id: string; reason: string }[] = [];

  for (const thread of buildThreads(readings)) {
    const state = stateOf(thread, morning);
    const nightsSpanned = new Set(thread.readings.map((r) => r.entry.morning)).size;
    if (state === "resolved_earlier" && nightsSpanned === 1) {
      for (const r of thread.readings) hidden.push({ id: r.entry.id, reason: "Resolved on the same night it was logged, before this shift" });
      continue;
    }
    if (thread.topic.id === "system" && state !== "new_tonight") {
      for (const r of thread.readings) hidden.push({ id: r.entry.id, reason: "Information about an earlier night only" });
      continue;
    }
    const item = composeItem(thread, state, context);
    item.refs.forEach((id) => listed.add(id));
    ranked.push({ item, rank: thread.topic.rank });
  }
  const seenHidden = new Set<string>();
  for (const h of hidden) {
    if (listed.has(h.id) || seenHidden.has(h.id)) continue;
    seenHidden.add(h.id);
    handover.notShown.push(h);
  }

  ranked.sort((a, b) => PRIORITY_ORDER[a.item.priority] - PRIORITY_ORDER[b.item.priority] || a.rank - b.rank || (a.item.headline < b.item.headline ? -1 : 1));
  handover.items = ranked.map((r) => r.item);
  const unclear = handover.items.filter((i) => i.topic === "unknown" || i.topic === "unsupported").length;
  if (unclear > 0) warnings.push(`${unclear} ${unclear === 1 ? "entry" : "entries"} could not be interpreted; read the original text.`);

  const byId = new Map(entries.map((e) => [e.id, e]));
  for (const id of handover.items.flatMap((i) => i.refs)) {
    const e = byId.get(id);
    if (e) handover.sources[id] = toSource(e);
  }
  verifyGrounding(handover, entries);
  return {
    handover, excluded, entries: entries.length,
    decisions: handover.items.map(({ topic, state, priority, refs, flags }) => ({ topic, state, priority, refs, flags: flags.length })),
  };
}

function toSource(e: Entry): Source {
  const logged = e.timestamp ?? (e.morning ? `Night of ${addDays(e.morning, -1)} to ${e.morning}` : "Night unknown");
  return { text: e.text, origin: e.origin, logged };
}

function stateOf(t: Thread, morning: string): State {
  if (t.open) return t.openedBy.entry.morning === morning ? "new_tonight" : "still_open";
  const closed = t.closedBy!.entry.morning;
  if (closed !== morning) return "resolved_earlier";
  return t.openedBy.entry.morning === morning ? "new_tonight" : "newly_resolved";
}

interface Context { tz: string; morning: string; readings: Reading[] }

function loggedLabel(e: Entry, tz: string): string {
  if (e.at !== null) {
    const local = localTime(e.at, tz);
    return `${day(local)} ${local.slice(11)}`;
  }
  return e.morning ? `on the night of ${day(addDays(e.morning, -1))} to ${day(e.morning)}` : "on an unknown night";
}

function place(t: Thread): string {
  const rooms = [...t.rooms];
  if (t.topic.site) return "Hotel";
  if (rooms.length > 1 && t.topic.id === "passport") return `Rooms ${list(rooms.sort())}`;
  if (rooms.length === 0) return t.topic.needsPlace ? "Room not recorded" : "Hotel";
  const near = t.readings.every((r) => !r.entry.room) && t.readings.some((r) => new RegExp(String.raw`(near|outside|dekat)\s+(room\s+|kamar\s+)?${rooms[0]}|${rooms[0]}\s*(附近|外面)`, "i").test(r.entry.text));
  return `${near ? "Near room" : "Room"} ${rooms[0]}`;
}

function composeItem(t: Thread, state: State, ctx: Context): HandoverItem {
  const latest = t.readings.at(-1)!;
  const refs = new Set(t.readings.map((r) => r.entry.id));
  const flags = [...latest.flags];
  let priority: Priority = t.open ? t.topic.open : "fyi";
  let action = t.open ? t.topic.action : "";

  if (t.open) {
    if (URGENT.test(latest.entry.text) && t.topic.id !== "suspicious") priority = "act";
    if (latest.signal === "assumed" || LOW.test(latest.entry.text)) priority = "fyi";
    if (t.topic.id === "checkout_request" && state === "still_open") priority = "pending";
    const scheduled = scheduledFor(latest.entry, ctx.tz);
    if (scheduled === ctx.morning) {
      priority = "act";
      action = `Work is scheduled for this morning (${day(scheduled)}); confirm it happens. ${action}`;
    } else if (scheduled && scheduled < ctx.morning) flags.push(`Work was scheduled for ${day(scheduled)}; no result is recorded.`);

    if (t.reopenedAfter) flags.push(`An earlier entry (logged ${loggedLabel(t.reopenedAfter.entry, ctx.tz)}) marked this as settled, but it was raised again.`);
    if (latest.entry.morning === null) flags.push("The night this was logged is unknown.");
    else if (latest.entry.morning !== ctx.morning) flags.push(`No update or resolution is recorded since the entry logged ${loggedLabel(latest.entry, ctx.tz)}.`);
    if (t.topic.needsPlace && t.rooms.size === 0) flags.push("No room is recorded.");
    for (const f of [departureFlag(latest.entry, ctx), ...topicFlags(t, refs, ctx)]) if (f) flags.push(f);
  }
  if (latest.language !== "en" && latest.language !== "unsupported") {
    flags.push(`The original is in ${LANGUAGE_NAME[latest.language]}. Only recognized terms are shown in English; read the source for the full meaning.`);
  } else if (latest.language === "unsupported") flags.push("The original is in a language this service does not read.");

  // A name is shown only when the item covers one room; otherwise it would be attached to the wrong guests.
  const guest = STAFF_ONLY_TOPICS.has(t.topic.id) || t.rooms.size > 1 ? null : t.readings.findLast((r) => r.entry.guest)?.entry.guest;
  const label = t.open ? t.topic.label : t.topic.closedLabel ?? t.topic.label;
  const resolved = state === "newly_resolved" || state === "resolved_earlier" ? ", resolved" : "";
  const headline = `${place(t)}${guest ? ` (${guest})` : ""}: ${label}${resolved}`;
  const detail = detailOf(latest, ctx.tz);
  const text = [`${headline}.`, detail, action && `Next: ${action}`, flags.length > 0 && `Check: ${flags.join(" ")}`].filter(Boolean).join(" ");
  return { text, priority, state, refs: [...refs], topic: t.topic.id, headline, detail, action, flags };
}

function detailOf(r: Reading, tz: string): string {
  const logged = loggedLabel(r.entry, tz);
  if (r.topic.id === "suspicious" || r.entry.text.trim() === "") return `Logged ${logged}.`;
  if (r.language === "en") return `Logged ${logged}: "${keySentences(r)}"`;
  const terms = r.language === "unsupported" ? [] : GLOSSARY.filter(([re]) => re.test(r.entry.text)).map(([, en]) => en);
  // The outcome comes from the negation-aware reading, never from a keyword alone.
  if (r.signal === "closed" && r.language !== "unsupported") terms.push("marked as settled by staff");
  const found = [...terms, ...findFacts(r.entry.text)];
  return `Logged ${logged}.${found.length > 0 ? ` Recognized: ${found.join(", ")}.` : ""}`;
}

/** Date of planned work named by weekday, counted from the day the entry was written. */
function scheduledFor(e: Entry, tz: string): string | null {
  if (e.at === null || !/schedul|booked for|will (come|attend)|dijadwalkan|安排|预约/i.test(e.text)) return null;
  const weekday = WEEKDAYS.findIndex((w) => new RegExp(w, "i").test(e.text));
  if (weekday < 0) return null;
  const local = localTime(e.at, tz);
  const start = Number(local.slice(11, 13)) < 7 ? local.slice(0, 10) : addDays(local.slice(0, 10), 1);
  const gap = (weekday - new Date(`${start}T00:00:00Z`).getUTCDay() + 7) % 7;
  return addDays(start, gap);
}

/** "Tomorrow" written after midnight can mean two dates. Report both; never choose. */
function departureFlag(e: Entry, ctx: Context): string | null {
  if (!DEPARTURE.test(e.text) || !TOMORROW.test(e.text) || e.morning === null) return null;
  let flag: string;
  const local = e.at === null ? null : localTime(e.at, ctx.tz);
  if (local && Number(local.slice(11, 13)) >= 7) {
    flag = `"Tomorrow" refers to ${day(addDays(local.slice(0, 10), 1))}, counted from the original entry.`;
  } else {
    flag = `Departure date is unclear: "tomorrow" in this overnight entry could mean ${day(e.morning)} or ${day(addDays(e.morning, 1))}.`;
  }
  const room = e.room ?? findRooms(e.text)[0];
  const stay = ctx.readings.findLast((r) => r.entry.at !== null && r.rooms.includes(room ?? "") && /^check_in/.test(r.entry.type ?? "") &&
    (!e.guest || !r.entry.guest || e.guest === r.entry.guest) && /\b\d+ nights?\b/i.test(r.entry.text));
  if (stay) {
    const count = Number(/\b(\d+) nights?\b/i.exec(stay.entry.text)![1]);
    const arrived = localTime(stay.entry.at!, ctx.tz).slice(0, 10);
    flag += ` The check-in record of ${day(arrived)} for ${count} nights points to ${day(addDays(arrived, count))} (${stay.entry.id}).`;
  }
  return flag;
}

function topicFlags(t: Thread, refs: Set<string>, ctx: Context): string[] {
  const flags: string[] = [];
  const checkIns = ctx.readings.filter((r) => r.topic === CHECK_IN && r.rooms.some((room) => t.rooms.has(room)));
  if (t.topic.id === "occupancy") {
    const record = checkIns.at(-1);
    if (record) {
      refs.add(record.entry.id);
      flags.push(`The check-in record and the room check disagree (${record.entry.id}). An early departure is not confirmed.`);
    }
  }
  if (t.topic.id === "passport") {
    const since = t.openedBy.entry.morning;
    const later = checkIns.filter((r) => since !== null && r.entry.morning !== null && r.entry.morning > since);
    for (const r of later) {
      refs.add(r.entry.id);
      flags.push(`A later check-in to room ${r.rooms[0]} is also recorded (logged ${loggedLabel(r.entry, ctx.tz)}); confirm whose passport is outstanding.`);
    }
    // The deadline is used only when an entry inside the cutoff states it.
    const hours = t.readings.map((r) => /\b(\d+)[ -]hours?\b[^.]{0,20}check-?in/i.exec(r.entry.text)?.[1]).findLast(Boolean);
    if (hours) {
      const unknown: string[] = [];
      for (const room of [...t.rooms].sort()) {
        const record = checkIns.find((r) => r.rooms.includes(room) && r.entry.at !== null);
        if (!record) { unknown.push(room); continue; }
        refs.add(record.entry.id);
        const due = record.entry.at! + Number(hours) * 3_600_000;
        const passed = due <= shiftEnd(ctx.morning, ctx.tz);
        const dueLocal = localTime(due, ctx.tz);
        flags.push(`Room ${room}: the ${hours}-hour deadline, counted from the check-in logged ${loggedLabel(record.entry, ctx.tz)}, ${passed ? "passed" : "is"} on ${day(dueLocal)} ${dueLocal.slice(11)}.`);
      }
      if (unknown.length > 0) flags.push(`No exact check-in time is recorded for ${unknown.length > 1 ? "rooms" : "room"} ${list(unknown)}, so the deadline cannot be confirmed; treat as urgent.`);
    }
  }
  return flags;
}

/** Last check before anything is returned. A failure here becomes an error response, never a partial report. */
export function verifyGrounding(h: Handover, entries: Entry[]): void {
  const covered = new Set([...h.items.flatMap((i) => i.refs), ...h.notShown.map((n) => n.id)]);
  for (const e of entries) if (!covered.has(e.id)) throw new GroundingError(`entry ${e.id} is not accounted for`);
  const byId = new Map(entries.map((e) => [e.id, e]));
  for (const item of h.items) {
    const cited = item.refs.map((id) => {
      const e = byId.get(id);
      if (!e || h.sources[id]?.text !== e.text) throw new GroundingError(`source ${id} is missing or altered`);
      return e;
    });
    if (cited.length === 0) throw new GroundingError("item has no source");
    const quote = /: "([\s\S]*)"$/.exec(item.detail)?.[1];
    for (const part of quote?.split(" … ") ?? []) {
      const flat = (s: string) => s.replace(/^… /, "").replace(/\s+/g, " ").trim();
      if (!cited.some((e) => flat(e.text).includes(flat(part)))) throw new GroundingError("quoted text is not in the cited source");
    }
    const evidence = cited.map((e) => `${e.id} ${e.room ?? ""} ${e.text}`.toUpperCase()).join("\n");
    for (const room of item.headline.split(":")[0]!.match(/\d{1,4}[A-Z]?\b/g) ?? []) {
      if (!evidence.includes(room)) throw new GroundingError(`room ${room} is not in the cited source`);
    }
    const guest = /\((.+?)\):/.exec(item.headline)?.[1];
    if (guest && !cited.some((e) => e.guest === guest)) throw new GroundingError("guest is not in the cited source");
  }
}
