# Test results and output

Captured 2026-12-23 on macOS with Node v26.15.1, from commit e4df6b0. Personal paths and network
addresses were removed; nothing else was edited. These are a snapshot: the current status is in
[GitHub Actions](https://github.com/Ritik7nehra/policytwin-/actions/workflows/ci.yml).

| Check | Result | Output |
|---|---|---|
| Typecheck | passed | [typecheck.txt](typecheck.txt) |
| Unit, integration, AI evals | 318 passed, 21 opt-in live tests skipped (no PostgreSQL in this run; CI includes it) | [tests.txt](tests.txt) |
| Planted defects | 10 of 10 caught | [planted-defects.txt](planted-defects.txt) |
| Dependency audit | 0 vulnerabilities | [audit.txt](audit.txt) |
| Production build | passed | [build.txt](build.txt) |
| Smoke test | passed (in-memory store) | [smoke.txt](smoke.txt) |
| Playwright (local Chrome) | 27 passed | [e2e.txt](e2e.txt) |
| Terminal demo | BLOCK, then PASS after repair | [demo.txt](demo.txt) |
| Live health check | HTTP 200 | [live-health.txt](live-health.txt) |

Demo reports (download to view): [BLOCK on version B](demo-reports/block-version-b.html) ·
[PASS on version C](demo-reports/pass-version-c.html)
