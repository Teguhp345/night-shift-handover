import { readFileSync } from "node:fs";
import type { HandoverRequest } from "../src/schema.js";

// Tests run from the repository root through npm.
const sample = JSON.parse(readFileSync("data/events.json", "utf8"));
const prose = readFileSync("data/night-logs.md", "utf8");

export const sampleRequest = (morningDate: string): HandoverRequest =>
  structuredClone({ hotel: sample.hotel, events: sample.events, proseText: prose, morningDate });
