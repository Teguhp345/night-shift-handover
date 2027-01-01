import { findRooms, sentences } from "./extract.js";
import { detectLanguage, type Language } from "./language.js";
import type { Entry } from "./normalize.js";
import { readSignal, textSignal, type Signal } from "./signals.js";
import { classify, looksLikeInstruction, SCANNER, SUSPICIOUS, UNKNOWN, UNSUPPORTED, type Topic } from "./topics.js";

/** An entry as read for one topic. An entry can carry two topics, such as a scanner outage and a passport backlog. */
export interface Reading {
  entry: Entry;
  topic: Topic;
  language: Language;
  signal: Signal;
  rooms: string[];
  flags: string[];
}

export interface Thread {
  topic: Topic;
  readings: Reading[];
  rooms: Set<string>;
  open: boolean;
  /** First reading since the issue was last closed. */
  openedBy: Reading;
  closedBy: Reading | null;
  /** The closing entry that a later entry contradicted. */
  reopenedAfter: Reading | null;
}

const CHATTER = /^((hi|hello|hey|dear|good (morning|evening)|thanks|thank you|regards|cheers|that'?s (it|all)|all|team|everyone|from me|for (now|tonight)|have a good day|halo|selamat (pagi|malam)|semua|terima kasih|大家好|谢谢|以上)[\s,.!。！，]*)+$/iu;
const SCANNER_STATE = /\bscanner\b[^.]{0,40}\b(offline|down|broken|not working|back online|online again|working again|fixed)\b/i;
const REFERS_BACK = /\bre:|\bupdate\b|\bagain\b|\bstill\b|\bdisput|\bearlier\b|\bprevious|\bthe (no-show |same )?(charge|issue|leak|problem)\b|\blagi\b|\bmasih\b|又|还是|仍/i;

/** Greetings and lead-ins carry no fact. Anything else that is not understood is kept and shown. */
export const isChatter = (e: Entry) =>
  e.origin === "prose" && !/\d/.test(e.text) &&
  ((CHATTER.test(e.text) && textSignal(e.text) === "unstated") || (e.text.length <= 60 && /[:：]$/.test(e.text)));

export function readEntry(entry: Entry): Reading[] {
  const language = detectLanguage(entry.text);
  const isEvent = entry.origin === "event";
  const mentioned = findRooms(entry.text);
  const rooms = entry.room ? [entry.room.toUpperCase()] : mentioned.slice(0, 1);

  if (entry.text.trim() === "") {
    const topic = classify(entry.type, "", false);
    const closed = readSignal("", entry.status, isEvent).signal === "closed";
    return [{ entry, topic, language: "en", signal: closed ? "closed" : "open", rooms, flags: ["The entry has no description."] }];
  }
  // Checked first so that such text can never match, close, or change a real issue.
  if (looksLikeInstruction(entry.text)) {
    return [{ entry, topic: SUSPICIOUS, language, signal: "open", rooms, flags: ["The instructions in this message were not followed."] }];
  }
  const { signal, flags } = readSignal(entry.text, entry.status, isEvent);
  if (language === "unsupported") {
    // A structured type and status are still reliable; the wording is not.
    const byType = entry.type ? classify(entry.type, "", false) : UNKNOWN;
    return [{
      entry, topic: byType === UNKNOWN ? UNSUPPORTED : byType, language,
      signal: isEvent && signal === "closed" ? "closed" : "open", rooms, flags: [],
    }];
  }
  const topic = classify(entry.type, entry.text, signal === "closed");
  const result: Reading[] = [{
    entry, topic, language, signal, flags,
    rooms: topic.id === "passport" && !entry.room ? mentioned : topic.site ? [] : rooms,
  }];
  const scanner = topic === SCANNER ? null : SCANNER_STATE.exec(entry.text);
  if (scanner) {
    const up = /online|working again|fixed/i.test(scanner[1]!);
    result.push({ entry, topic: SCANNER, language, signal: up ? "closed" : "open", rooms: [], flags: [] });
  }
  return result;
}

const sameGuest = (t: Thread, r: Reading) => {
  const known = t.readings.map((x) => x.entry.guest).filter(Boolean);
  return !r.entry.guest || known.length === 0 || known.includes(r.entry.guest);
};

function related(t: Thread, r: Reading): boolean {
  if (t.topic !== r.topic || [SUSPICIOUS, UNKNOWN, UNSUPPORTED].includes(r.topic)) return false;
  const place = r.topic.site || r.rooms.some((room) => t.rooms.has(room));
  if (!place || !sameGuest(t, r)) return false;
  // A closed issue is reopened only when the new entry points back to it.
  return t.open || (r.signal !== "closed" && REFERS_BACK.test(r.entry.text));
}

/** Links entries about the same topic and place, in time order. */
export function buildThreads(readings: Reading[]): Thread[] {
  const threads: Thread[] = [];
  for (const r of readings) {
    const closed = r.signal === "closed";
    const matches = threads.filter((t) => related(t, r));
    const first = matches[0];
    if (!first) {
      const loose = r.rooms.length === 0 && !r.topic.site && ![SUSPICIOUS, UNKNOWN, UNSUPPORTED].includes(r.topic)
        ? threads.filter((t) => t.topic === r.topic && t.open) : [];
      if (loose.length > 0) {
        r.flags.push(`May concern an earlier ${r.topic.label.toLowerCase()} entry (${loose.map((t) => t.readings[0]!.entry.id).join(", ")}), but no room is given, so they were not linked.`);
        if (closed) for (const t of loose) t.readings.at(-1)!.flags.push(`A later entry (${r.entry.id}) may resolve this, but no room is given to confirm it.`);
      }
      threads.push({ topic: r.topic, readings: [r], rooms: new Set(r.rooms), open: !closed, openedBy: r, closedBy: closed ? r : null, reopenedAfter: null });
      continue;
    }
    // One entry can cover issues that were opened separately, such as a combined passport backlog.
    for (const other of matches.slice(1)) {
      first.readings.push(...other.readings);
      other.rooms.forEach((room) => first.rooms.add(room));
      threads.splice(threads.indexOf(other), 1);
    }
    if (!first.open && !closed) {
      first.reopenedAfter = first.closedBy;
      first.openedBy = r;
    }
    // A partial update must not close rooms it does not mention.
    const missing = [...first.rooms].filter((room) => !r.rooms.includes(room));
    const partial = closed && r.topic.id === "passport" && missing.length > 0;
    if (partial) r.flags.push(`This entry does not cover room ${missing.join(", ")}, so the issue stays open.`);
    first.readings.push(r);
    r.rooms.forEach((room) => first.rooms.add(room));
    first.open = !closed || partial;
    first.closedBy = first.open ? null : r;
  }
  return threads;
}

/** Key sentences of an entry, always as exact quotes. Gaps are marked. */
export function keySentences(r: Reading, limit = 300): string {
  const all = sentences(r.entry.text);
  const pool = r.topic === SCANNER ? all.filter((s) => /scanner/i.test(s)) : all;
  const keep = new Set<number>();
  if (pool.join(" ").length <= limit) pool.forEach((_, i) => keep.add(i));
  else {
    let used = 0;
    const score = (s: string) => (textSignal(s) === "open" ? 2 : 0) + (r.topic.text?.test(s) ? 2 : 0) + (findRooms(s).length ? 1 : 0);
    const order = pool.map((s, i) => ({ s, i, score: score(s) })).sort((a, b) => b.score - a.score || a.i - b.i);
    for (const { s, i } of order) {
      if (keep.size > 0 && used + s.length > limit) continue;
      keep.add(i);
      used += s.length;
    }
  }
  let out = "";
  let last = -1;
  for (const i of [...keep].sort((a, b) => a - b)) {
    if (out || i > 0) out += i === last + 1 ? " " : out ? " … " : "… ";
    out += pool[i];
    last = i;
  }
  return out.trim();
}
