/** Hour of the local morning at which a night shift ends. */
export const SHIFT_END_HOUR = 7;

const OFFSET = /^([+-])(\d{2}):?(\d{2})$/;
const DAY_MS = 86_400_000;

/** Accepts a fixed offset ("+08:00"), "Z", or an IANA name ("Asia/Singapore"). */
export function isValidTimezone(tz: string): boolean {
  if (tz === "Z") return true;
  const m = OFFSET.exec(tz);
  if (m) return Number(m[2]) <= 14 && Number(m[3]) < 60;
  try {
    new Intl.DateTimeFormat("en", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

function offsetMs(epoch: number, tz: string): number {
  if (tz === "Z") return 0;
  const m = OFFSET.exec(tz);
  if (m) {
    const minutes = Number(m[2]) * 60 + Number(m[3]);
    return (m[1] === "-" ? -minutes : minutes) * 60_000;
  }
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: tz, hourCycle: "h23",
    year: "numeric", month: "numeric", day: "numeric",
    hour: "numeric", minute: "numeric", second: "numeric",
  }).formatToParts(epoch);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  const local = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second"));
  return local - Math.floor(epoch / 1000) * 1000;
}

/** Epoch milliseconds of 07:00 local time on the given date. */
export function shiftEnd(date: string, tz: string): number {
  const wall = Date.parse(`${date}T00:00:00Z`) + SHIFT_END_HOUR * 3_600_000;
  // The second pass corrects the guess when the offset changes near this time (DST).
  const guess = wall - offsetMs(wall, tz);
  return wall - offsetMs(guess, tz);
}

export function addDays(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

/** The morning whose handover first covers this moment. 07:00 itself belongs to the shift that is ending. */
export function morningOf(epoch: number, tz: string): string {
  const localDate = new Date(epoch + offsetMs(epoch, tz)).toISOString().slice(0, 10);
  return epoch <= shiftEnd(localDate, tz) ? localDate : addDays(localDate, 1);
}

/** Local wall-clock time as "YYYY-MM-DDTHH:MM". */
export function localTime(epoch: number, tz: string): string {
  return new Date(epoch + offsetMs(epoch, tz)).toISOString().slice(0, 16);
}
