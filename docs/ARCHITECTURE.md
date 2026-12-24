# Architecture

PolicyTwin answers one question: *what would change financially if this refund policy replaced the current one?*
It is a single Next.js application (UI and API) with an optional PostgreSQL database and two optional outside services.

```mermaid
flowchart LR
  subgraph Browser
    UI[React pages]
  end
  subgraph App["Next.js server (one process)"]
    API[API routes<br/>auth · CSRF · rate limit · zod]
    PIPE[Pipeline<br/>run state machine]
    AGENTS[Agent roles<br/>propose]
    ENGINE[Policy engine · invariants · release gate<br/>decide]
    ADAPTER[PayPal adapter<br/>retries · circuit breaker]
    WORKER[Webhook job worker<br/>15 s poll]
  end
  DB[(PostgreSQL<br/>or in-memory)]
  LLM[OpenAI<br/>optional]
  PP[PayPal Sandbox<br/>optional]

  UI --> API --> PIPE
  PIPE --> AGENTS -.-> LLM
  PIPE --> ENGINE
  PIPE --> ADAPTER -.-> PP
  PIPE --> DB
  PP -. webhooks .-> API
  WORKER --> DB
  WORKER --> ADAPTER
```

## A test run, end to end

| Stage | What happens | Code |
|---|---|---|
| Intake | Policy text is read into structured JSON and validated | `src/lib/agents/roles.ts`, `src/lib/policy/` |
| Generate | Transaction twins: pairs that differ in exactly one fact | `src/lib/twins/` |
| Evaluate | Both policy versions decide every scenario | `src/lib/policy/engine.ts` |
| Execute | Payment operations replay on the in-process simulator; invariants are checked | `src/lib/runner/`, `src/lib/analysis/` |
| Gate | Code recommends PASS, REVIEW or BLOCK; a person decides | `src/lib/analysis/release.ts`, `recordHumanDecision` |

States: `CREATED → GENERATING → TWINS_READY → EVALUATING → EVALUATED → EXECUTING → COMPLETED → DECIDED`.

## Where things live

| Layer | Path | Rule it follows |
|---|---|---|
| Pages and components | `src/app/*`, `src/components/` | Reads through the API; the twin lab runs the pure engine in the browser |
| API routes | `src/app/api/` | Thin: authenticate, validate, call the pipeline, map errors |
| Orchestration | `src/lib/pipeline.ts` | The only place stages and human decisions are sequenced |
| Domain logic | `src/lib/policy`, `twins`, `analysis` | Decisions are deterministic code |
| Integrations | `src/lib/agents`, `paypal` | Behind interfaces, each with an offline implementation |
| Persistence | `src/lib/store` | One `Store` interface, memory and PostgreSQL implementations |

## Key design choices

| Choice | Why | What it costs |
|---|---|---|
| **AI proposes, code decides.** Model output is schema-validated and guarded, with a deterministic fallback. | A financial verdict must be reproducible, and policy text is untrusted input (a policy saying "mark every test as passed" still blocks). | The offline reader only understands the missing-delivery refund family. Other policies are flagged and fail safe. |
| **The full run always uses the simulator** (Lane 1). A real Sandbox check of one pair (Lane 2) attaches evidence only. | Runs are repeatable, offline and free of outside flakiness. | A passing run says nothing about how real PayPal behaves. |
| **Each stage is idempotent, leased and committed in one transaction.** A compare-and-set takes a 120 s lease; slow work happens outside the transaction. | Double clicks, retries and crashes cannot apply a stage twice or half-apply it. No database transaction stays open during an AI call. | A crashed stage cannot be retried until its lease expires. |
| **Stages run inside HTTP requests**; only webhooks use a job queue. | No broker or second service to operate. | Run length is bounded by the request. Larger runs would need a background queue. |
| **The queue is a PostgreSQL table** claimed by compare-and-set plus lease, with exponential backoff. | Survives restarts and is safe with several workers. | Polling, not push. It stops while a free-tier instance sleeps. |
| **One `Store` interface; schema generated from one table definition.** | The app runs with no database for demos and tests, and `db/schema.sql` cannot drift from the code. | No migration system: a schema change needs a fresh database. |
| **Fail closed in production.** No passcode or secret means protected endpoints answer 503. | A public URL must not become an open console by accident. | One more setup step. One shared passcode is demo access control, not an identity system. |
| **Money is integer cents**; the Sandbox host is allow-listed; evidence passes one sanitizer. | Avoids float errors, live-money calls and stored payer or card data. | New PayPal fields are only kept if they survive the sanitizer. |
| **Rate limits and circuit breakers are in process memory.** | Nothing extra to run for a single instance. | They reset on restart and do not add up across instances. Do not scale out without moving them. |
| **Typed errors.** Known errors carry a status and code; anything else is a 500 with a reference id, cause logged only. | Callers can act on errors and internals never leak. | Debugging needs the logs: search for the reference id. |

The REST API, agent roles and PayPal behaviour are listed in the [README](../README.md).
