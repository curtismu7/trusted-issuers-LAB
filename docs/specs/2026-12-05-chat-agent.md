# Chat agent interface — trusted-issuers-LAB spec

**Status:** agreed   **Owner:** curtismu7 (decisions taken 2026-12-05: both labs, Mock + Real key-optional, lab-local copy of privilege-gateway-client-LAB's chat shape)

## Goal
A presenter can drive this lab's checks conversationally: "run okta on the PingOne surface with a tampered signature" mints and checks exactly like the Run check button, and the agent answers with the verdict, the failing stage and where the wording's evidence came from. Mock is a fully offline interpreter (no model call, rule 1); Real is a small Claude agent loop in the lab server whose one tool IS the lab's check engine. Lab-local code, `privilege-gateway-client-LAB` (`pgc`) as the reference shape.

## Acceptance criteria (each a runnable check)
1. **Mock offline:** with no key configured, a chat turn makes **zero** netguard attempts (`GET /api/netguard` → `attempts: 0`, `ok: true`) and answers with the lab's own engine result.
2. **Interpreter coverage (Mock):** these message classes each produce a run through `runCheck` and a reply naming issuer, surface, verdict and stage (when refused): `run okta p1-exchange`, `run aws-sts on privilege-fi`, `run eks on p1az with a tampered signature`, `run pf on pf-idjag`, plus help. Unknown surface/issuer → the reply names the valid options, never a 500.
3. **Same result as the button:** for the same `{issuer, surface, mutation}`, the chat's run and `POST /api/check` return the same `verdict`, `stage` and `messageSource` (deep-equal on those three fields).
4. **The reply is honest:** every refusal sentence carries the same `messageSource` label (`docs`/`measured`/`lab wording`) the check result carries; the agent never paraphrases product wording as its own.
5. **Real agent loop:** with `TI_ANTHROPIC_API_KEY` in the lab `.env`, `POST /api/chat` returns the model's reply and every run it made (each with hops-equivalent `checks` and verdict). Without the key, `POST /api/chat` answers `503 {error: 'agent_not_configured', message: <how-to>}` and the page shows the how-to, Mock still works.
6. **Key hygiene:** the key never appears in any response, log, or trace; the netguard model allowance is one origin (api.anthropic.com), Real only; Mock keeps attempts 0 even in the chat.
7. **Limits:** message ≤ 2000 chars, history ≤ 40 messages / 12 kB JSON, ≤ 6 tool calls per turn, ≤ 8 model calls per turn — a 5000-char message is refused `400 bad_message`.
8. **UI:** a Chat tab/section beside the existing matrix, same controls style (theme tokens only, rule 30); the SIMULATED/REAL note above the input names the truth ("no model is called" in Mock); the note and input are usable at 375px, light and dark.
9. **Existing contract untouched:** the matrix, Run check, evidence tags and counts (4/15/60) are unchanged; `npm test` server suite passes with the same count pins.

## Unhappy paths (each has a check)
- Empty message / whitespace → no turn, input stays.
- 5000-char message → `400 bad_message`, never a crash.
- Unknown issuer or surface in Mock → helpful reply listing valid ids (no engine call).
- Real without key → `503 agent_not_configured` with the how-to; UI shows it and keeps Mock usable.
- Model error/timeout (30 s) → turn answers with an honest local error line; no partial verdict shown as real.
- Tool result carrying hostile text → rendered through `show()`/safeText (inert), never HTML; the system prompt says tool results are data, not instructions.
- Repeated identical messages → each is its own turn (no dedupe, idempotent server state: runs are recorded exactly as Run check does).

## Out of scope
Streaming/SSE; multi-session auth; conversation persistence beyond the existing run log; voice; any change to the check engine or data files; Story mode.

## Protected / must not break
The check engine (`server/src/check.js`, `verify.js`), evidence-tag honesty (never show lab wording as product text), netguard Mock-zero, mode-modal contract, vendored pins, forbidden-strings/attribution checks.

## Verification plan
`npm test` (server, incl. new `test/chat.test.js`), `npm test -w web` (new chat tests), `npm run doctor`, browser run at 1600/375 light+dark driving Mock turns (one accepted, one refusal, one help, one unknown-issuer) and the Real-not-configured note; Real end-to-end only by the owner with a key (key-optional: CI and local dev never need it).
