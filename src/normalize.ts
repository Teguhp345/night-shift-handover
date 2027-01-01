import { parseProse } from "./prose.js";
import type { HandoverRequest } from "./schema.js";
import { morningOf, shiftEnd } from "./time.js";

/** One source entry, from either format, in a common shape. */
export interface Entry {
  id: string;
  origin: "event" | "prose";
  /** Original description or verbatim excerpt. */
  text: string;
  /** Morning whose handover first covers this entry; null when unknown. */
  morning: string | null;
  /** Exact time when the source has one. */
  at: number | null;
  timestamp: string | null;
  type: string | null;
  room: string | null;
  guest: string | null;
  status: string | null;
}

export interface Normalized {
  entries: Entry[];
  warnings: string[];
  /** Entries after the cutoff. Counted for logging only; never shown to later stages. */
  excluded: number;
}

const blankToNull = (v: string | null | undefined) => (v && v.trim() ? v.trim() : null);

/** Merges both formats and drops everything after 07:00 on the requested morning. */
export function normalize(req: HandoverRequest): Normalized {
  const { timezone } = req.hotel;
  const cutoff = shiftEnd(req.morningDate, timezone);
  const warnings: string[] = [];
  const entries: Entry[] = [];
  const seen = new Map<string, string>();
  let excluded = 0;

  for (const e of req.events) {
    const at = Date.parse(e.timestamp);
    if (at > cutoff) {
      excluded++;
      continue;
    }
    let id = e.id;
    const fingerprint = JSON.stringify([at, e.type, e.room, e.guest, e.description, e.status]);
    if (seen.has(id)) {
      if (seen.get(id) === fingerprint) {
        warnings.push(`Event ${id} was sent more than once with the same content; counted once.`);
        continue;
      }
      let n = 2;
      while (seen.has(`${id}#${n}`)) n++;
      id = `${id}#${n}`;
      warnings.push(`Event ID ${e.id} is used by different events; the later one is shown as ${id}.`);
    }
    seen.set(id, fingerprint);
    entries.push({
      id, origin: "event", text: e.description ?? "",
      morning: morningOf(at, timezone), at, timestamp: e.timestamp,
      type: blankToNull(e.type), room: blankToNull(e.room),
      guest: blankToNull(e.guest), status: blankToNull(e.status)?.toLowerCase() ?? null,
    });
  }

  const prose = parseProse(req.proseText, req.morningDate);
  warnings.push(...prose.warnings);
  for (const p of prose.entries) {
    if (p.morning !== null && p.morning > req.morningDate) {
      excluded++;
      continue;
    }
    let id = p.id;
    while (seen.has(id)) id = `log_${id}`;
    seen.set(id, p.text);
    entries.push({
      id, origin: "prose", text: p.text, morning: p.morning, at: null,
      timestamp: null, type: null, room: null, guest: null, status: null,
    });
  }

  // Input order is not reliable. Prose has no exact time, so it sorts at the end of its own night.
  const sortKey = (e: Entry) => e.at ?? (e.morning ? shiftEnd(e.morning, timezone) : -Infinity);
  entries.sort((a, b) => {
    const x = sortKey(a), y = sortKey(b);
    return x === y ? 0 : x < y ? -1 : 1;
  });
  return { entries, warnings, excluded };
}
