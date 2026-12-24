# Test plan

## What must not go wrong

| Risk | Covered by |
|---|---|
| Money moves wrongly (double refund, over-refund, wrong currency) | unit: invariants, engine, money · integration: simulated PayPal, pipeline |
| An unsafe policy is released | unit: release · integration: concurrency, API · E2E: release gate |
| A model or policy text steers the verdict | evals: 15 sample policies, guard and fallback tests |
| Real money or payer data is touched | integration: live adapter (sandbox guard, no-card guard) · unit: sanitizer |
| Another visitor's data is readable or writable | integration: security |
| Retries, crashes or duplicate events corrupt state | integration: concurrency, webhook lifecycle, store, resilience, startup |
| The UI misleads or cannot be used | E2E: journey, interaction, axe accessibility |

## Layers

| Layer | Folder | Command | Tests |
|---|---|---|---|
| Unit | `tests/unit` | `npm run test:unit` | 124 |
| Integration | `tests/integration` | `npm run test:integration` | 161, plus 5 opt-in live |
| AI evals | `tests/evals` | `npm run test:evals` | 33, plus 16 opt-in live |
| End to end | `tests/e2e` | `npm run build && npm run test:e2e` | 27 |

Counts are from a run without PostgreSQL on 2026-12-23. Setting `TEST_DATABASE_URL` adds the store contract suite against
a real server (CI does this). The suite **drops the schema**, so it only accepts a database whose name contains `test`.

The AI evals exercise the deterministic agents and the guards with synthetic model output. They do **not** measure a live
model; `EVAL_LIVE=1` does, and needs `OPENAI_API_KEY`.

If Playwright's Chromium is not installed, run `npx playwright install chromium` or point `PW_CHROMIUM_PATH` at a local Chrome.

## When each runs

| When | What |
|---|---|
| While editing | `npm run typecheck && npm test` (a few seconds) |
| Every pull request and push to `main` | CI: audit, typecheck, all Vitest, planted defects, demo, build, smoke test, Playwright |
| Before a release that touches PayPal or AI code | [`LIVE_VALIDATION.md`](LIVE_VALIDATION.md), by hand |

A change is ready when CI is green and any new behaviour or fixed bug has a test that fails without it.

## Regressions the tests catch

`npm run test:regressions` plants each bug below in a temporary copy of the code and fails unless a named test fails.
It is run in CI, so this table stays true or the build breaks.

| Planted bug | Caught by |
|---|---|
| Amount exactly at the refund cap is no longer refunded | engine, API and pipeline tests |
| `PayPal-Request-Id` ignored, so a retry refunds twice | simulated PayPal and pipeline tests |
| A failed financial invariant no longer blocks release | `release.test.ts` |
| A person can approve a BLOCKed release | API and concurrency tests |
| Production PayPal host accepted | `live-adapter.test.ts` |
| One session can read another's data | `security.test.ts` |
| Cross-origin requests accepted | `security.test.ts` |
| Webhook marked processed although the PayPal lookup failed | `webhook-lifecycle.test.ts` |
| Payer or card sub-tree no longer stripped from evidence | `sanitize.test.ts` |
| A live stage lease is ignored, so two callers run one stage | `concurrency.test.ts` |

## Bugs found while writing this plan

| Bug | How it showed | Now guarded by |
|---|---|---|
| `/api/health` answered 500, not 503, when the database was down at startup | Started the server against a closed port | `startup.test.ts` |
| No `error` listener on the PostgreSQL pool, so a dropped idle connection raised an uncaught error | Code review against node-postgres behaviour | `startup.test.ts` |
| Removing `payer` from the sanitizer's deny list failed no test | Planted-defect check | `sanitize.test.ts` |
| Two E2E tests raced the UI (`count()` before re-render; key press before the URL update) | Failed 3 runs out of 3 on a fast machine | Both now wait for the state they depend on |

## Not covered

Real PayPal Sandbox and OpenAI calls, a deployed environment, load testing, browsers other than Chromium, and manual
accessibility testing (screen readers, zoom, forced colours).
