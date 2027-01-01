# Decisions

## Time

- Start: 2027-01-01 13:46 WIB
- Stop: 2027-01-01 15:36 WIB (total 1 hour 49 minutes 51 seconds)
- Prepared before the start: repository with the brief, sample data, and `.gitignore` (commits of 31 December 2026); subdomain with HTTPS and Nginx pointing to port 3030; working rules for the AI assistant. No service code was written before the start.
- Also before the start: I read the brief and sample data, and briefly discussed the approach with Claude, including whether to use an AI model. I had not decided at that point. The design and all service code were done within the recorded time.

## What I built

- `POST /handover`, which accepts both formats and returns items with a priority, a state, and sources.
- A browser view to choose a morning, open the original source, see loading and errors, and retry.
- Structured logs, 24 automated tests, and a deployment on a VPS with PM2 and Nginx.

The service uses rules only. There is no AI model in the running service.

**Why rules:** the same input always gives the same result, there is no extra API cost, and guest data is not sent to another company. A rule cannot invent a sentence. The price is weaker understanding of new wording.

## What I skipped, and why

- **Full translation.** Indonesian and Mandarin entries get an English label and recognized terms, not a translation. Other languages are shown in the original and flagged.
- **Database and scheduler.** The brief sends the full history in each request, so neither was needed.
- **Login and rate limits.** The public page only shows the sample hotel, but a real hotel would need both.

## Reconciliation across nights

1. Entries after 07:00 hotel time are removed first, so a later fact cannot leak into an earlier morning.
2. Each entry gets a topic, a room, and an outcome. Entries with the same topic and room become one issue.
3. The state is calculated for the requested morning:
   - `new_tonight`: opened in the latest shift
   - `still_open`: opened earlier, with no recorded resolution
   - `newly_resolved`: opened earlier and resolved in the latest shift
   - `resolved_earlier`: resolved in a previous shift
4. A settled issue can reopen. Room 312 was marked as settled, then the guest disputed the charge, so it is open again.
5. If an entry has no room, it is not linked by guessing. The possible link is flagged.

Daytime events from 07:00 to 23:00 count as new in the next handover, so they are not lost between two reports.

## Grounding and unclear input

- English details are exact quotes. Headlines and next steps are fixed templates chosen by topic.
- Before answering, the code checks that every source exists and is unchanged, every quote is in a cited source, and the room and guest in the headline are in a cited source. If a check fails, the answer is `500`, not a partial report.
- Next steps are suggestions. The manager decides what to do.
- Every entry is either in an item or in `notShown` with a reason.
- Missing rooms, unclear dates, status conflicts, and unconfirmed fixes are flagged. "Tomorrow" written after midnight is shown as two possible dates.
- When the wording is unclear, the issue stays open.
- Text that tries to instruct the tool, such as the note from room 214, is shown for review. It cannot close or change another issue.

**Limit of these checks:** they prove that a quote is real, not that the rules understood it. A wrong topic or priority is still possible, so the source is one click away.

## Known limits on unseen input

- Unknown topics appear as "Unclassified entry" under pending. This is safe but less useful.
- Unusual wording can give a wrong topic or outcome. Sarcasm and complex negation are not understood.
- One log bullet about two different problems may become one item.
- Two different problems with the same topic and room can be joined into one issue.
- If the caller sends only the last night, older issues cannot be seen.

## Where AI helped most

Claude wrote most of the code and tests and found many of the contradictions in the sample data. I chose the rules-only design, the languages, and the English default, approved the act list, and ran the tests, API requests, commits, and deployment.

## One AI mistake that was verified and fixed

The AI-written Mandarin glossary reported an unfixed leak as settled.

- **Claim:** the AI-written Mandarin glossary reported outcomes correctly.
- **Checked against:** a new entry that is not in the sample data: `503房 漏水，还没修好。` ("Room 503 leaking, still not fixed").
- **How:** Claude ran a throwaway script that calls `createHandover` with unseen English, Indonesian, Mandarin, Thai, and Spanish entries.
- **Result:** wrong. The item said "Recognized: marked as settled by staff", the opposite of the source. The keyword for "fixed" also matched inside "not fixed". All tests passing at that point missed it.
- **Fix:** outcomes now come only from the negation-aware signal, not from the glossary.
- **Test:** `negated outcomes are never reported as settled` in `test/handover.test.ts`, run with `npm test`.
- **Commit:** `5deb65b`. The mistake was found and fixed before this commit, so the wrong version is not in the history.

A second check sent a 300 KB log full of room numbers. It blocked the server for 35 seconds. After the fix it takes about 0.1 seconds, covered by `a very long log entry does not block the server` (commit `3304673`).

## Hours 3 to 6

1. Add a model only for entries the rules cannot read, labelled "machine translated", with the same source checks.
2. Test with real logs from several hotels and measure missed links and wrong priorities.
3. Store the history per hotel and create the handover automatically at 07:00, with an alert when a feed is missing.
4. Add login, rate limits, and a way for managers to report a wrong item.

## One thing that surprised me

The data itself: what the night events and the log actually contained. Room 208 stood out. The entry is in Mandarin, and I cannot fully translate it myself. What I understood is that the guest could not open the safe and wanted to leave for the airport soon.

It also made my view of the service clear: it summarizes what was recorded for the manager to read the next morning. What to do about it is the manager's decision.
