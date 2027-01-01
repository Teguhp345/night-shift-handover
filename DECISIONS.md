# Decisions (draft, completed in the final stage)

## Time

- Start: 2027-01-01 13:46 WIB
- Stop: to be recorded

## Verification log

Recorded when it happened.

### AI-written glossary reported an unfixed leak as settled

- **Claim:** the AI-written Mandarin glossary reported outcomes correctly.
- **Checked against:** a new entry that is not in the sample data: `503房 漏水，还没修好。` ("Room 503 leaking, still not fixed").
- **How:** ran a throwaway script that calls `createHandover` with unseen English, Indonesian, Mandarin, Thai, and Spanish entries.
- **Result:** wrong. The item said "Recognized: marked as settled by staff", the opposite of the source. The keyword for "fixed" also matched inside "not fixed". All tests passing at that point missed it.
- **Fix:** outcomes now come only from the negation-aware signal, not from the glossary.
- **Test:** `negated outcomes are never reported as settled` in `test/handover.test.ts`, run with `npm test`.
- **Commit:** found and fixed before the first commit of the handover rules, so the wrong version is not in the history.
