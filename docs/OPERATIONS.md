# Operations

## Build and run

| | |
|---|---|
| Node.js | 22.12 or later (CI and Render use 22) |
| Build | `npm ci && npm run build` |
| Start | `npm start` (listens on `PORT`, default 3000) |
| Smoke test | `bash scripts/smoke.sh` after a build |

## Configuration

Every variable is listed in [`.env.example`](../.env.example). In production `DEMO_PASSCODE` and `SESSION_SECRET`
(16+ characters) are required. `DATABASE_URL` is needed to keep data across restarts.
Never commit `.env`. Changing `SESSION_SECRET` signs everyone out.

## Database setup

1. Create an empty PostgreSQL database (CI tests against version 16).
2. Set `DATABASE_URL` (and `DATABASE_SSL=true` if the host requires TLS with a non-public CA).
3. Start the app. On the first request it creates missing tables and indexes and seeds the read-only example.

`db/schema.sql` is the same schema for manual setup; regenerate it with `npm run db:schema`.
There are **no migrations**. An old v1 database is refused at startup, and any future column change needs a fresh
database or a hand-written migration.

`DATABASE_SSL=true` encrypts but does not verify the server certificate. Prefer a private network connection.

## Deploy (Render)

`render.yaml` defines one web service and one PostgreSQL database.

1. Render → **New** → **Blueprint** → choose the repository.
2. Set `DEMO_PASSCODE` and any optional `sync: false` secrets. `SESSION_SECRET` is generated.
3. Open `/api/health` and check `status`, `runtime.db_mode: "postgres"` and `checks.access_control: "passcode"`.
4. For Sandbox webhooks, point them at `https://<service>/api/webhooks/paypal` and set `PAYPAL_WEBHOOK_ID`.

**CI does not gate deploys by default.** Render can deploy a commit whether or not the checks passed. To gate it, set the
service's auto-deploy to "after CI checks pass" in the Render dashboard, and protect `main` in GitHub.

Free plans: the web service sleeps when idle (slow first request, and no webhook retries while asleep), and free
PostgreSQL expires. Check Render's current terms. Run **one instance** (rate limits are per process).

## Health checks

`GET /api/health` needs no sign-in and returns no secrets.

| HTTP | `status` | Meaning | Action |
|---|---|---|---|
| 200 | `healthy` | Normal | None |
| 200 | `degraded` | A PayPal or OpenAI circuit is open; see `dependencies` | Check that service's status; it retries after 30 s |
| 503 | `unavailable`, `checks.startup: "failed"` | Could not start: database unreachable, old schema, or non-sandbox PayPal URL | Read the `startup failed` log line. It retries on the next request |
| 503 | `unavailable`, `checks.database: "error"` | Database lost after startup | Restore the database; no restart needed |
| 503 | `unavailable`, `checks.access_control: "misconfigured"` | Missing or short passcode or secret | Fix the variables and redeploy |

`queue` shows webhook jobs: a growing `queued` or any `failed` needs a look.
This one endpoint serves as both liveness and readiness, so a database outage also marks the instance unhealthy.

## Logs

One JSON object per line on stdout (`ts`, `level`, `msg`, plus fields), sanitized before writing. On Render use the
service's **Logs** tab. Render keeps them for a limited time; forward them elsewhere if you need history.

| Search for | Meaning |
|---|---|
| `"level":"error"` | Anything needing attention |
| `err_…` | The reference shown to a user who got a 500 |
| `startup failed` | The app could not initialise |
| `idle database connection error` | PostgreSQL dropped a connection; harmless once, investigate if repeated |
| `circuit opened` | An outside dependency is failing |
| `webhook signature verification failed` | Wrong `PAYPAL_WEBHOOK_ID`, or a forged request |
| `taking over a stale stage lease` | A run stage crashed and was retried |

There are no metrics or alerts. At minimum, point an uptime monitor at `/api/health`.

## Recovery

**Bad deploy.** Roll back to the previous deploy in the Render dashboard, or revert the commit and push. Confirm with
`/api/health`. A rollback does not undo database changes.

**Run stuck or failed.** `POST /api/test-runs/:id/resume` continues from the last completed stage. If it answers 409
"already in progress", wait for the 120 s lease to expire.

**Database restart.** No action: the pool reconnects on the next query. Confirm with `/api/health`.

**Database lost or expired.** A startup log saying `getaddrinfo ENOTFOUND dpg-…` with the deploy stuck on its health
check means this. Create a new one and set `DATABASE_URL`; on Render with this Blueprint, rename the database in
`render.yaml` (both places), push, and sync the Blueprint. The schema and example are recreated;
policies, runs and decisions are **gone** unless you have a backup. Nothing in this repository takes backups. To keep data:

```bash
pg_dump "$DATABASE_URL" -Fc -f policytwin.dump
pg_restore -d "$NEW_DATABASE_URL" --no-owner policytwin.dump
```

Restore into an empty database, before the app first connects to it, and test the restore before you rely on it.

**Webhooks failing.** `FAILED_RETRYABLE` events retry by themselves, up to 8 attempts. `FAILED_PERMANENT` events are
not re-applied, even if PayPal sends them again. After fixing the cause, requeue one by hand:

```sql
UPDATE webhook_events SET status = 'FAILED_RETRYABLE', attempts = 0 WHERE id = '<event id>' AND status = 'FAILED_PERMANENT';
UPDATE jobs SET status = 'QUEUED', attempts = 0, run_at = now() WHERE dedupe_key = 'webhook:<event id>';
```

**Leaked secret.** Rotate it at the source (Render, PayPal or OpenAI), update the variable and redeploy.
