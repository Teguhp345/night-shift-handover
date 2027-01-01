import { TOPICS } from "./topics.js";

export type Language = "en" | "id" | "zh" | "unsupported";

const OTHER_SCRIPT = /[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Thai}\p{Script=Arabic}\p{Script=Cyrillic}\p{Script=Devanagari}\p{Script=Tamil}\p{Script=Hebrew}\p{Script=Khmer}\p{Script=Lao}\p{Script=Myanmar}\p{Script=Bengali}\p{Script=Greek}]/u;
const ID_WORDS = /\b(yang|tidak|belum|sudah|kamar|tamu|dan|dengan|untuk|saya|minta|rusak|masih|dari|karena|akan|bisa|tolong|perlu|besok|malam|pagi|bocor|mati|hilang|ke|di|ini|itu|ada)\b/gi;
const EN_WORDS = /\b(the|a|an|is|was|were|are|and|to|of|in|for|not|no|on|at|by|from|with|has|have|had|guest|room|still|out|up|needs?|late|called|checked|broken|coming|reported|between|floors|water|leaking|leak|fixed|resolved|noise|deposit)\b/gi;

/** Coarse detection: it only decides which word list may be trusted for an entry. */
export function detectLanguage(text: string): Language {
  if (OTHER_SCRIPT.test(text)) return "unsupported";
  if ((text.match(/\p{Script=Han}/gu) ?? []).length >= 2) return "zh";
  const id = (text.match(ID_WORDS) ?? []).length;
  const en = (text.match(EN_WORDS) ?? []).length;
  if (id > en) return "id";
  // One function word is enough for a terse note, but not for a long sentence in another Latin-script language.
  const words = (text.match(/\p{L}+/gu) ?? []).length;
  // Terse staff notes such as "Aircon noisy" have no function words but use a known English term.
  if (en === 0 && words <= 8 && /^[\x00-\x7F]*$/.test(text) && TOPICS.some((t) => t.text?.test(text))) return "en";
  return en > 0 && en >= words / 15 ? "en" : "unsupported";
}

export const LANGUAGE_NAME: Record<Language, string> = {
  en: "English", id: "Indonesian", zh: "Mandarin", unsupported: "an unsupported language",
};
