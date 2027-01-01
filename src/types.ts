export type Priority = "act" | "pending" | "fyi";
export type State = "still_open" | "newly_resolved" | "new_tonight" | "resolved_earlier";

export interface HandoverItem {
  /** Complete statement: headline, source detail, next step, and points to check. */
  text: string;
  priority: Priority;
  state: State;
  refs: string[];
  topic: string;
  headline: string;
  detail: string;
  /** Proposed next step; empty when none is needed. */
  action: string;
  /** Missing, contradictory, or unconfirmed points. */
  flags: string[];
}

export interface Source {
  text: string;
  origin: "event" | "prose";
  /** Event timestamp, or the night the prose log was written for. */
  logged: string;
}

export interface Handover {
  morningDate: string;
  items: HandoverItem[];
  sources: Record<string, Source>;
  warnings: string[];
  /** Entries read but deliberately not listed, so nothing is dropped silently. */
  notShown: { id: string; reason: string }[];
}
