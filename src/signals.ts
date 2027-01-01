/** What an entry says about its issue. */
export type Signal = "open" | "closed" | "assumed" | "unstated";

const STRONG_OPEN = /\bstill\b|\bnot yet\b|\bstays?\b|\bremains?\b|\bneeds?\b|\bpending\b|\bwaiting\b|\bawaiting\b|\boutstanding\b|\bunresolved\b|\bplease\b|\bchase\b|\bfollow[- ]?up\b|\bshould (reconcile|check|call|fix|confirm)|\bto be (confirmed|fixed|collected)|\bbelum\b|\bmasih\b|\bperlu\b|\btolong\b|\bmohon\b|\bmenunggu\b|还没|尚未|尽快|需要|请|仍/i;
const WEAK_OPEN = /\bbroken\b|acting up|\bcan'?t\b|\bcannot\b|couldn'?t|won'?t|not working|\brusak\b|\bmati\b|tidak (bisa|berfungsi)|打不开|不行|无法|坏/i;
const CLOSED = /\b(resolved|fixed|settled?|sorted|repaired|completed|handled|all (fine|good|ok|okay)|smooth|collected|deposit taken|paid|delivered|handed over|leak stopped|back online)\b|\b(selesai|beres|lunas|aman|sudah (diperbaiki|dibayar|diganti|ditangani|kembali))\b|解决了|修好|搞定|没事了|处理好|已(经)?[^，。]{0,12}(解决|修好|付|完成|处理)|settle\s*了/gi;
const NEGATION = /(\bnot\b|\bnever\b|n't\b|\bno\b|\bbelum\b|\btidak\b|\bbukan\b|没|未|不)[^.。!?！？,，;]{0,20}$/i;
const ASSUMED = /\b(assum\w*|presumabl\w*|probably|i think|i guess|supposedly|sepertinya|mungkin|kayaknya)\b|应该|可能|估计/i;

const clean = (text: string) => text.replace(/no[- ]?show/gi, "noshow");

function closedState(text: string): "yes" | "negated" | "none" {
  let result: "negated" | "none" = "none";
  for (const m of text.matchAll(CLOSED)) {
    if (!NEGATION.test(text.slice(Math.max(0, m.index - 40), m.index))) return "yes";
    result = "negated";
  }
  return result;
}

/** Reads the outcome from wording alone. Open wording beats closed wording, so doubt stays visible. */
export function textSignal(raw: string): Signal {
  const text = clean(raw);
  const closed = closedState(text);
  if (STRONG_OPEN.test(text) && !(closed === "yes" && ASSUMED.test(text))) return "open";
  if (closed === "yes") return ASSUMED.test(text) ? "assumed" : "closed";
  return closed === "negated" || WEAK_OPEN.test(text) ? "open" : "unstated";
}

const CLOSED_STATUS = new Set(["resolved", "closed", "done", "completed", "complete", "fixed"]);
const OPEN_STATUS = new Set(["unresolved", "pending", "open", "in_progress", "in progress", "new", "escalated"]);

export function readSignal(text: string, status: string | null, isEvent: boolean): { signal: Signal; flags: string[] } {
  const fromText = textSignal(text);
  if (!isEvent) {
    return {
      signal: fromText,
      flags: fromText === "assumed" ? ["Staff assumed this was resolved; no confirmation is recorded."]
        : fromText === "unstated" ? ["The log does not state an outcome."] : [],
    };
  }
  if (status && CLOSED_STATUS.has(status)) {
    if (fromText === "open" || /^\s*holding\b|\bholding an? /i.test(text)) {
      return { signal: "open", flags: [`Status says "${status}" but the text describes something still outstanding.`] };
    }
    return { signal: "closed", flags: [] };
  }
  if (status && OPEN_STATUS.has(status)) {
    const conflict = fromText === "closed" ? [`Status says "${status}" but the text reads as resolved.`]
      : /for awareness|for info(rmation)? only|\bfyi\b/i.test(text) ? [`Status says "${status}" but the text says it is for awareness.`] : [];
    return { signal: "open", flags: conflict };
  }
  return { signal: fromText, flags: [status ? `Unknown status "${status}".` : "No status recorded."] };
}
