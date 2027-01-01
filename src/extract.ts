const ROOM_WORD = String.raw`(?:rooms?|rm|kamar|房间|客房)`;
const ROOM_LIST = new RegExp(String.raw`${ROOM_WORD}\s*(?:no\.?\s*)?#?(\d{1,4}[A-Z]?(?:\s*(?:,|&|and|dan|和|、|/)\s*(?:and\s+)?\d{1,4}[A-Z]?\b)*)`, "giu");
const BARE = /(?<![\d:.,$€£¥#-])\b([1-9]\d{2,3})\b(?![\d:%]|[.,]\d)/gu;
const MONEY_BEFORE = /(?:SGD|USD|IDR|MYR|RM|Rp|S?\$|EUR|THB|CNY|RMB)\.?\s*$/i;
const UNIT_AFTER = /^\s*(?:SGD|USD|IDR|MYR|dollars?|元|块|hours?|minutes?|mins?|hrs?|am|pm|jam|年|k\b)/i;

/** Room numbers in the order they appear. Money, times, and years are skipped. */
export function findRooms(text: string): string[] {
  const found: { at: number; room: string }[] = [];
  for (const m of text.matchAll(ROOM_LIST)) {
    for (const n of m[1]!.matchAll(/\d{1,4}[A-Z]?/giu)) found.push({ at: m.index + n.index, room: n[0].toUpperCase() });
  }
  for (const m of text.matchAll(BARE)) {
    const n = m[1]!;
    if (/^(19|20)\d\d$/.test(n)) continue;
    if (MONEY_BEFORE.test(text.slice(Math.max(0, m.index - 8), m.index)) || UNIT_AFTER.test(text.slice(m.index + n.length, m.index + n.length + 12))) continue;
    found.push({ at: m.index, room: n });
  }
  return [...new Set(found.sort((a, b) => a.at - b.at).map((f) => f.room))];
}

/** Amounts and clock times that can be read in any language. */
export function findFacts(text: string): string[] {
  const facts = text.match(/(?:SGD|USD|IDR|MYR|Rp|S?\$)\.?\s?\d[\d.,]*\d|\b\d{1,2}:\d{2}\b/gi) ?? [];
  return [...new Set(facts)];
}

/** Sentences as exact slices of the source. */
export function sentences(text: string): string[] {
  return text.split(/(?<=[.!?])\s+|(?<=[。！？])\s*|[\r\n]+/u).map((s) => s.trim()).filter(Boolean);
}
