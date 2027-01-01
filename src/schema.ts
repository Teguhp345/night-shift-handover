import { z } from "zod";
import { isValidTimezone } from "./time.js";

const optionalText = z.string().nullish();

const eventSchema = z.looseObject({
  id: z.string().trim().min(1),
  // An explicit offset is required: without one the shift cannot be determined safely.
  timestamp: z.iso.datetime({ offset: true }),
  type: z.string(),
  room: optionalText,
  guest: optionalText,
  // Missing text or status is accepted here and flagged later, not rejected.
  description: optionalText,
  status: optionalText,
});

export const requestSchema = z.looseObject({
  hotel: z.looseObject({
    id: z.string().trim().min(1),
    name: z.string().trim().min(1),
    timezone: z.string().refine(isValidTimezone, "Expected an offset such as +08:00 or an IANA time zone"),
  }),
  events: z.array(eventSchema),
  proseText: z.string(),
  morningDate: z.iso.date(),
});

export type HandoverRequest = z.infer<typeof requestSchema>;
export type InputEvent = z.infer<typeof eventSchema>;
