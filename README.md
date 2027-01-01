# Night-shift handover

Turns structured front-desk events and free-text night logs into an action-first handover for the morning manager. Every item links to its original source.

- Browser: https://handover.teguhprabowo.my.id
- API: `POST https://handover.teguhprabowo.my.id/handover`

## Try it

```bash
curl -s -X POST https://handover.teguhprabowo.my.id/handover \
  -H "Content-Type: application/json" \
  --data-binary @examples/lumen-2026-05-30.json
```

`examples/custom-hotel.json` is a second request with another hotel, in Indonesian and Mandarin. On Windows PowerShell, use `curl.exe` and put the `@examples/...` part in quotes.

## Run locally

Needs Node.js 22 or later.

```bash
npm ci
npm test
npm start
```

Open http://127.0.0.1:3030. Settings are optional; see `.env.example`.

## API

The request body needs `hotel`, `events`, `proseText`, and `morningDate`. Send the full history, not only the last night: the service stores nothing.

| Answer | Meaning |
|---|---|
| `200` | Handover with `items`, `sources`, and `warnings`. Read the warnings: an empty list is not an all-clear. |
| `4xx` | The input is invalid. `details` names the fields. |
| `500` | The handover could not be generated. |

Each item has `text`, `priority`, `state`, and `refs`. Extra fields: `headline`, `detail`, `action`, `flags`, and `topic`. `notShown` lists entries that were read but left out, with the reason.

## Code map

| File | Job |
|---|---|
| `src/schema.ts` | Validate the request |
| `src/prose.ts`, `src/normalize.ts` | Turn both formats into dated entries and apply the 07:00 cutoff |
| `src/language.ts`, `src/topics.ts`, `src/signals.ts`, `src/extract.ts` | Read language, topic, outcome, and room |
| `src/threads.ts` | Link entries about the same issue |
| `src/handover.ts` | Set state and priority, write items, check grounding |
| `src/app.ts` | HTTP, errors, and logs |
| `public/` | Browser view |

## Debug a bad handover

Logs are JSON, one line each. Every response has an `x-request-id` header that matches `reqId` in the log.

- `stage: "handover"` shows the hotel, the morning, and the topic, state, priority, and source IDs of every item.
- `stage: "generate"` shows why a handover failed.
- `stage: "validate"` shows which fields were rejected.

Guest names and log text are not written to the logs.
