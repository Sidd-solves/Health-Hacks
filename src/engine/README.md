# CareThread engine

Everything behind the UI: document import and checks, AI extraction with exact citations, the append-only event log, time travel, the deterministic rules that decide completion, deadlines and escalation, permissions, API routes, fictional demo data and evaluation. **All data is fictional. Nothing here is clinically validated.**

## How it fits together

```
upload / paste / FHIR sandbox
  -> ingest: hash, dedupe, injection screen, exact patient match, 4 dates, issues   (pipeline/ingest.ts)
  -> awaiting_confirmation: a person confirms patient, type, dates, source           (commands.confirmDocument)
  -> AI steps, each a real AIRun; post-checks keep only facts whose quotes are found  (pipeline/steps/*)
  -> verified facts become EVENTS (append-only)                                       (events/append.ts)
  -> projector replays events known at `asOf` -> CaseState                            (projector/project.ts)
  -> rules decide: matching, completion, timing, escalation, dedupe, worklist         (rules/*)
  -> API routes (thin) -> UI, and Sidd's AI via src/engine/index.ts
```

**AI reads, rules decide.** The model only extracts; every displayed fact carries a `Citation` whose `quote === document.text.slice(start, end)` (offsets computed by code). Labels, statuses, timing numbers, dates and barriers are re-derived from the located words, so a model can't upgrade "evaluate for X" into a diagnosis or invent a deadline.

## Commands

| | |
|---|---|
| `npm test` | unit + integration + adversarial (offline, deterministic) |
| `npm run test:e2e` | the main demo through the HTTP route handlers |
| `npm run check` | lint, typecheck, tests, e2e, build (the CI gate) |
| `npm run demo:run -- --scripted` | rehearse the main demo (dry run with the labeled test double) |
| `npm run demo:run` | rehearse the main demo with the real model (needs `ANTHROPIC_API_KEY`) |
| `npx tsx --conditions=react-server scripts/smoke-live.ts` | one real call per extraction step; proves the key and structured outputs |
| `npm run eval:live -- --runs 3` | full evaluation with live model calls; records responses to `data/model-cache` |
| `npm run eval` | replay recorded responses (deterministic) |
| `npm run snapshots` | regenerate `data/fictional/snapshots/*.json` for the UI |
| `npm run db:reset` | seed the configured store (Supabase if keys are set, else `.data/carethread.json`) |

## Configuration (`.env.local`, never committed)

- `ANTHROPIC_API_KEY`: live model calls. Without it, steps fail visibly (`AIRun.status = failed`, "no recorded response and no model credentials"), never fabricated.
- `NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`: Postgres store (apply `supabase/migrations/*.sql` first). Without them: local file store.
- `FHIR_SANDBOX_URL`: defaults to the HAPI public R4 test server.
- `CARETHREAD_RECORD=1`: write live responses to `data/model-cache` (commit them so demos and CI replay deterministically).
- `CARETHREAD_SCRIPTED_MODEL=1`: dev only. Uses the hand-written test double; every AIRun says `scripted-test-double (not a model)`.
- `CARETHREAD_REQUIRE_ACTOR=1`: GET requests must send `x-carethread-actor`.

## What is real, sandbox, simulated

| | Status |
|---|---|
| AI extraction | Real model calls when a key is configured; otherwise visibly failed runs |
| Outbound messages | **Simulated** (`delivery.simulated = true`, "no real message sent") |
| FHIR | **Sandbox** (public synthetic test data), read-only |
| Demo clock / inject | **Simulation** controls that run the real pipeline and rules |
| Patients and records | **Fictional**, hand-written |
| Identity | **Demo only.** There is no login: the caller states who they are (`actor` in POST bodies, `x-carethread-actor` on GETs, a demo clinician for MCP). The engine enforces every permission for that stated role on the server, but it does not prove the caller is that person. A real deployment would take the actor from an authenticated session instead. |

## Safety properties (each has tests)

Exact citations (R2), no wording upgrades (R3), missing stays missing (R4), four dates and time travel by `recordedAt` (R5), completion ladder and false-completion catch (R6), no invented deadlines (R9), draft != sent != delivered != read (R10), append-only with supersede (R11), document text is data (R12), patient-reported stays patient-reported (R13), no demographic inference (R14), real AIRuns (R16), server-side permissions (R17), no alert spam (R18), restraint (R19). See `src/engine/adversarial` for the attacks that were tried.
