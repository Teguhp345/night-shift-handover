import { addDays } from "./time.js";

export interface ProseEntry {
  id: string;
  /** Exact slice of the input; never edited. */
  text: string;
  /** Morning that ended the night this entry was written for; null when the log gives no usable date. */
  morning: string | null;
}

export interface ProseResult {
  entries: ProseEntry[];
  warnings: string[];
}

interface Line { text: string; start: number; end: number }

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, mei: 5, jun: 6, jul: 7,
  aug: 8, agu: 8, sep: 9, oct: 10, okt: 10, nov: 11, dec: 12, des: 12,
};
const MONTH = "(jan(?:uary|uari)?|feb(?:ruary|ruari)?|mar(?:ch|et)?|apr(?:il)?|may|mei|june?|juni|july?|juli|aug(?:ust)?|agu(?:stus)?|sept?(?:ember)?|o[ck]t(?:ober)?|nov(?:ember)?|de[cs](?:ember)?)";
const DATE = new RegExp(
  [
    String.raw`(?<y1>\d{4})-(?<m1>\d{1,2})-(?<d1>\d{1,2})`,
    String.raw`(?:(?<y2>\d{4})\s*年\s*)?(?<m2>\d{1,2})\s*月\s*(?<d2>\d{1,2})\s*[日号]?`,
    String.raw`\b(?<d3>\d{1,2})(?:st|nd|rd|th)?\s+(?<m3>${MONTH})\b\.?(?:,?\s+(?<y3>\d{4}))?`,
    String.raw`\b(?<m4>${MONTH})\.?\s+(?<d4>\d{1,2})(?:st|nd|rd|th)?\b(?:,?\s+(?<y4>\d{4}))?`,
  ].join("|"),
  "giu",
);
const WEEKDAYS: [RegExp, number][] = [
  [/\b(sun(day)?|minggu)\b|(?:周|星期|礼拜)[日天]/iu, 0],
  [/\b(mon(day)?|senin)\b|(?:周|星期|礼拜)一/iu, 1],
  [/\b(tues?(day)?|selasa)\b|(?:周|星期|礼拜)二/iu, 2],
  [/\b(wed(nesday)?|rabu)\b|(?:周|星期|礼拜)三/iu, 3],
  [/\b(thu(rs?(day)?)?|kamis)\b|(?:周|星期|礼拜)四/iu, 4],
  [/\b(fri(day)?|jumat|jum'at)\b|(?:周|星期|礼拜)五/iu, 5],
  [/\b(sat(urday)?|sabtu)\b|(?:周|星期|礼拜)六/iu, 6],
];
const NIGHT = /\b(night|evening|shift|malam)\b|夜|晚/iu;
const MORNING = /\b(morning|pagi)\b|早|晨/iu;
const HEADING = /^\s{0,3}#{1,6}\s+/;
const BULLET = /^(\s*)(?:[-*•]|\d{1,2}[.)])\s+/;

interface FoundDate { year?: number; month: number; day: number; index: number }

function findDates(text: string): FoundDate[] {
  return [...text.matchAll(DATE)].map((m) => {
    const g = m.groups ?? {};
    const year = g.y1 ?? g.y2 ?? g.y3 ?? g.y4;
    const monthText = (g.m1 ?? g.m2 ?? g.m3 ?? g.m4)!;
    return {
      ...(year ? { year: Number(year) } : {}),
      month: MONTHS[monthText.toLowerCase().slice(0, 3)] ?? Number(monthText),
      day: Number(g.d1 ?? g.d2 ?? g.d3 ?? g.d4),
      index: m.index,
    };
  });
}

function toIso(year: number, month: number, day: number): string | null {
  const d = new Date(Date.UTC(year, month - 1, day));
  if (d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) return null;
  return d.toISOString().slice(0, 10);
}

function weekdayNear(text: string): number | null {
  return WEEKDAYS.find(([re]) => re.test(text))?.[1] ?? null;
}

/** Turns a heading such as "Night of Wed 27 May → morning Thu 28 May" into the morning date. */
function headingMorning(line: string, requested: string, warnings: string[]): string | null {
  const dates = findDates(line);
  const last = dates.at(-1);
  if (!last) return null;
  const before = line.slice(dates.at(-2)?.index ?? 0, last.index);
  const weekday = weekdayNear(before.slice(-14)) ?? weekdayNear(line.slice(last.index));

  let iso: string | null = null;
  const year = last.year ?? dates.find((d) => d.year)?.year;
  if (year) {
    iso = toIso(year, last.month, last.day);
  } else {
    // No year in the log: take the nearest one, preferring a year in which the weekday is right.
    const base = Number(requested.slice(0, 4));
    const distance = (d: string) => Math.abs(Date.parse(d) - Date.parse(requested));
    const options = [base - 1, base, base + 1]
      .map((y) => toIso(y, last.month, last.day))
      .filter((d): d is string => d !== null)
      .sort((a, b) => distance(a) - distance(b));
    iso = options[0] ?? null;
  }
  const label = line.replace(HEADING, "").trim();
  if (!iso) {
    warnings.push(`Prose log heading has an invalid date: "${label}".`);
    return null;
  }
  if (weekday !== null && new Date(`${iso}T00:00:00Z`).getUTCDay() !== weekday) {
    warnings.push(`Weekday and date disagree in prose log heading "${label}"; used ${iso}.`);
  }
  // One date with night wording names the evening, so the shift ends the next morning.
  const eveningOnly = dates.length === 1 && !(MORNING.test(line) && !NIGHT.test(line));
  return eveningOnly ? addDays(iso, 1) : iso;
}

function splitLines(text: string): Line[] {
  const lines: Line[] = [];
  for (const m of text.matchAll(/[^\r\n]*(?:\r\n|\r|\n|$)/g)) {
    if (m[0] === "") continue;
    const body = m[0].replace(/[\r\n]+$/, "");
    lines.push({ text: body, start: m.index, end: m.index + body.length });
  }
  return lines;
}

/** One paragraph may cover several rooms: start a new excerpt where a sentence or line opens with another room. */
function splitByRoom(block: string): string[] {
  const parts: string[] = [];
  let start = 0;
  let room: string | undefined;
  for (const m of block.matchAll(/(?:^|(?<=[.!?])\s+|(?<=[。！？])\s*|[\r\n]+\s*)(?:(?:room|kamar|房间?)\s*)?(\d{3,4})(?!\d|[.,:]\d)/giu)) {
    if (room !== undefined && m[1] !== room) {
      parts.push(block.slice(start, m.index));
      start = m.index;
    }
    room = m[1];
  }
  parts.push(block.slice(start));
  return parts.map((p) => p.trim()).filter(Boolean);
}

function isNightHeading(line: string): boolean {
  if (BULLET.test(line) || findDates(line).length === 0) return false;
  if (HEADING.test(line)) return true;
  // A plain line counts only when it opens with the night or date, so a dated remark stays an entry.
  const start = line.trim().slice(0, 12);
  const opensAsTitle = /^\W*\d/u.test(start) || /^(the\s+)?(night|evening|morning|shift|malam|pagi|夜|晚)/iu.test(start) || weekdayNear(start) !== null;
  return opensAsTitle && line.trim().length <= 80 && (NIGHT.test(line) || MORNING.test(line)) && !/[.!?。！？]\s*$/.test(line);
}

/** Splits a free-text log into dated entries. Every entry is a verbatim excerpt. */
export function parseProse(text: string, requestedMorning: string): ProseResult {
  const warnings: string[] = [];
  const entries: ProseEntry[] = [];
  const lines = splitLines(text);
  const hasNightHeading = lines.some((l) => isNightHeading(l.text));

  let morning: string | null = null;
  let seenNight = false;
  let open: { start: number; end: number; indent: number | null } | null = null;

  const close = () => {
    if (!open) return;
    for (const part of splitByRoom(text.slice(open.start, open.end))) {
      entries.push({ id: `prose_${String(entries.length + 1).padStart(3, "0")}`, text: part, morning });
    }
    open = null;
  };

  for (const line of lines) {
    if (isNightHeading(line.text)) {
      close();
      seenNight = true;
      morning = headingMorning(line.text, requestedMorning, warnings);
      continue;
    }
    const blank = line.text.trim() === "";
    if (blank || /^\s*([-*_])(?:\s*\1){2,}\s*$/.test(line.text) || HEADING.test(line.text)) {
      close();
      continue;
    }
    // Quoted introduction above the first dated night describes the file, not a shift.
    if (!seenNight && hasNightHeading && /^\s*>/.test(line.text)) continue;

    const bullet = BULLET.exec(line.text);
    const current = open as { start: number; end: number; indent: number | null } | null;
    const nested = bullet && current?.indent != null && bullet[1]!.length > current.indent;
    if (bullet && !nested) {
      close();
      open = { start: line.start + bullet[0].length, end: line.end, indent: bullet[1]!.length };
    } else if (current) {
      current.end = line.end;
    } else {
      open = { start: line.start, end: line.end, indent: null };
    }
  }
  close();

  const undated = entries.filter((e) => e.morning === null).length;
  if (undated > 0) {
    warnings.push(`${undated} prose ${undated === 1 ? "entry has" : "entries have"} no usable date; the night cannot be confirmed.`);
  }
  return { entries, warnings };
}
