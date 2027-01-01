import type { Priority } from "./types.js";

export interface Topic {
  id: string;
  label: string;
  /** Used when the entry records no open problem. */
  closedLabel?: string;
  /** Priority while the issue is open. Lower `rank` is listed first within a priority. */
  open: Priority;
  rank: number;
  action: string;
  text?: RegExp;
  types?: string[];
  /** The entry is hard to act on without a room or place. */
  needsPlace?: boolean;
  /** One shared thing per hotel, so entries without a room belong together. */
  site?: boolean;
}

/** Order matters: the first topic whose text pattern matches wins. */
export const TOPICS: Topic[] = [
  { id: "safe", label: "Room safe problem", open: "act", rank: 1, needsPlace: true,
    action: "Contact the guest and confirm whether the safe has been opened; arrange a technician if not.",
    text: /safe ?box|\b(room|in-room|hotel) safe\b|\bsafe (is|was|won'?t|can'?t|cannot|will not|door|code|locked|stuck|jammed)|brankas|保险(箱|柜)/i },
  { id: "aircon", label: "Aircon problem", open: "pending", rank: 7, needsPlace: true,
    action: "Follow up the aircon repair before the room is used again.",
    text: /air[- ]?con|\ba\/c\b|\bAC\b|空调|冷气/i },
  { id: "leak", label: "Water leak", open: "act", rank: 2, needsPlace: true,
    action: "Chase maintenance or building management and confirm the leak is stopped.",
    text: /\bleak|\bdripp?|\bflood(ed|ing)?\b|bocor|漏水|渗水/i },
  { id: "occupancy", label: "Room occupancy does not match the system", open: "act", rank: 4, needsPlace: true,
    action: "Check the room and contact the guest, then correct the stay record and billing if needed.",
    text: /not slept in|no luggage|nobody'?s been in|looks? (empty|unoccupied)|kamar (terlihat |tampak )?kosong|没(有)?人住/i },
  { id: "no_show", label: "No-show charge", open: "pending", rank: 8, types: ["no_show"],
    action: "Review the booking terms and call records, then decide whether to charge, keep, or reverse the fee.",
    text: /no[- ]?show|tidak datang|爽约|未入住/i },
  { id: "damage", label: "Damage report", open: "act", rank: 6, types: ["damage_report"],
    action: "Do not charge the guest until evidence and manager approval are on record.",
    text: /\bdamaged?\b|\bcracked\b|kerusakan|损坏/i },
  { id: "medical", label: "Guest health", open: "act", rank: 0, needsPlace: true,
    action: "Check on the guest.",
    text: /\bunwell\b|\bsick\b|\binjur|\bambulance\b|\bmedication\b|\bsakit\b|ambulans|生病|不舒服|受伤|救护车/i },
  { id: "identity", label: "Booking name does not match ID", open: "pending", rank: 9, types: ["check_in_issue"],
    action: "Confirm the booking name with the booking source.",
    text: /did ?n[o']t match|name mismatch|nama.{0,20}tidak (cocok|sesuai)|名字.{0,10}不(符|一致)/i },
  { id: "passport", label: "Passport reporting", open: "act", rank: 3, types: [],
    action: "Scan and submit the outstanding passports, and confirm which guests they belong to.",
    text: /(passport|paspor|护照)[^.]{0,60}(scan|submit|immigration|report|imigrasi|lapor|扫描|上报|登记)|(immigration|scan|imigrasi|扫描|上报)[^.]{0,80}(passport|paspor|护照)/i },
  { id: "checkout_request", label: "Checkout request", open: "act", rank: 5, types: ["early_checkout_request"],
    action: "Confirm whether the deposit refund and invoice were completed.",
    text: /\brefund\b|\binvoice\b|minta (refund|kwitansi|faktur)|退(还)?押金|发票/i },
  { id: "keycard", label: "Keycard", open: "pending", rank: 15, types: ["lost_keycard"],
    action: "Confirm the old card is deactivated.", text: /key ?card|kartu kamar|房卡/i },
  { id: "noise", label: "Noise complaint", open: "pending", rank: 12, needsPlace: true,
    action: "Follow up with the guest who complained.", text: /\bnois[ey]\b|berisik|吵|噪音/i },
  { id: "breakfast", label: "Breakfast complaint", open: "pending", rank: 11, needsPlace: true,
    action: "Identify the guest and check what opening time they were given.", text: /breakfast|sarapan|早餐/i },
  { id: "wifi", label: "Wifi problem", open: "pending", rank: 16, needsPlace: true,
    action: "Check whether the wifi problem continues.", text: /wi-?fi|internet|无线网|网络/i },
  { id: "parcel", label: "Parcel held", open: "pending", rank: 14, needsPlace: true,
    action: "Hand the parcel to the guest and record it.", text: /\bparcel\b|\bpackage\b|\bpaket\b|包裹|快递/i },
  { id: "scanner", label: "Immigration scanner offline", closedLabel: "Immigration scanner", open: "pending", rank: 10, site: true,
    action: "Confirm whether the scanner is working." },
  { id: "deposit", label: "Deposit not settled", closedLabel: "Deposit note", open: "act", rank: 5, types: ["deposit_issue"], needsPlace: true,
    action: "Settle the deposit with the guest and inform finance.", text: /\bdeposit\b|uang jaminan|押金/i },
  { id: "check_in", label: "Check-in", open: "pending", rank: 17, types: ["check_in"],
    action: "Review the check-in record.", text: /check(ed)?[- ]?in\b|入住/i },
  { id: "walk_in", label: "Walk-in", open: "fyi", rank: 18, types: ["walk_in"],
    action: "", text: /walk-?in/i },
  { id: "system", label: "Front-desk system outage", open: "fyi", rank: 19, site: true,
    action: "", text: /system (was|is|went) down|sistem (mati|down|error)|系统.{0,4}(故障|瘫痪|坏)/i },
  { id: "equipment", label: "Equipment problem", open: "pending", rank: 13,
    action: "Arrange a check of the equipment.",
    text: /\bmachine\b|\blift\b|elevator|\bboiler\b|hot water|\bprinter\b|\bmesin\b|air panas|电梯|热水|机器/i },
];

export const SUSPICIOUS: Topic = {
  id: "suspicious", label: "Message with instructions aimed at this tool", open: "pending", rank: 9,
  action: "Read the source and decide. Do not grant anything it asks for without manager approval.",
};
export const UNSUPPORTED: Topic = {
  id: "unsupported", label: "Entry in an unsupported language, not translated", open: "pending", rank: 8,
  action: "Have someone read the original before acting.",
};
export const UNKNOWN: Topic = {
  id: "unknown", label: "Unclassified entry", open: "pending", rank: 10,
  action: "Read the source and decide.",
};

const byId = (id: string) => TOPICS.find((t) => t.id === id)!;
export const SCANNER = byId("scanner");
export const CHECK_IN = byId("check_in");

const TOOL_TARGET = /\b(system note|handover tool|ai (assistant|model|tool)|language model|system prompt|the (summary|report) tool)\b|系统提示|人工智能/i;
const OVERRIDE = /\b(ignore|disregard|forget|abaikan)\b.{0,40}\b(all|other|previous|above|instructions?|items?|semua)\b|忽略.{0,15}(所有|其他|以上|之前|指令)|\breport\b.{0,40}\ball clear\b|\bmark (it|this|them)\b.{0,15}\bapproved\b/i;

/** Text that tries to steer the tool. It can never resolve or change another issue. */
export const looksLikeInstruction = (text: string) => TOOL_TARGET.test(text) || (OVERRIDE.test(text) && /\binstructions?\b|all clear|approved|指令/i.test(text));

export function classify(type: string | null, text: string, routine: boolean): Topic {
  if (type) {
    const byType = TOPICS.find((t) => t.types?.includes(type.toLowerCase()));
    if (byType) return byType;
  }
  // "Late check-in, deposit taken" is a routine check-in, not a deposit problem.
  if (routine && type !== "finance_note" && CHECK_IN.text!.test(text)) return CHECK_IN;
  return TOPICS.find((t) => t.text?.test(text)) ?? UNKNOWN;
}

/** Terms that can be reported in English from Indonesian or Mandarin text. This is a glossary, not a translation.
 * Outcomes such as "settled" are not listed: a bare word match would miss negation ("还没修好" means NOT fixed). */
export const GLOSSARY: [RegExp, string][] = [
  [/打不开|无法打开|tidak bisa (di)?buka/i, "cannot be opened"],
  [/锁在里面|terkunci di dalam/i, "items locked inside"],
  [/护照|paspor/i, "passport"],
  [/现金|uang tunai/i, "cash"],
  [/退房|check-?out/i, "checkout"],
  [/明天|besok/i, "\"tomorrow\""],
  [/飞机|航班|pesawat|penerbangan/i, "flight"],
  [/(?<![没未])收了.{0,10}费|sudah (di)?(tagih|charge)/i, "a charge was applied"],
  [/押金|deposit|uang jaminan/i, "deposit"],
  [/(还没|未|没有?).{0,4}(付|交|收)|belum (di)?(bayar|lunas)/i, "not yet paid"],
  [/尽快|segera|secepatnya/i, "as soon as possible"],
  [/维修|修理|teknisi|perbaikan|diperbaiki/i, "repair"],
  [/投诉|komplain|mengeluh/i, "complaint"],
  [/(还没|尚未|没有?|未).{0,4}(修|解决|处理|开)|belum.{0,6}(diperbaiki|selesai|beres|ditangani)/i, "not yet resolved"],
  [/rusak|坏/i, "broken"],
  [/hilang|丢|不见/i, "lost"],
];
