# Jam3iyati — Technical Architecture

> Deliverables A (application architecture), D (entity relationship diagram) and 19 (technical architecture documentation).

## 1. System overview

```mermaid
flowchart LR
  subgraph Client["Phone / tablet / desktop browser (PWA)"]
    UI["Next.js App Router UI<br/>Arabic RTL · Tailwind"]
    SW["Service worker<br/>(static cache, push)"]
    SIO["socket.io-client"]
    LK["livekit-client (optional)"]
  end
  subgraph Edge["Caddy reverse proxy (HTTPS, HSTS, headers)"]
  end
  subgraph App["Application tier"]
    FE["frontend container<br/>next start :3000"]
    BE["backend container<br/>Fastify :4000<br/>REST + Socket.IO + jobs"]
    PDF["Headless Chromium<br/>(Arabic PDF rendering)"]
  end
  subgraph Data["Data tier"]
    PG[("PostgreSQL 16<br/>constraints · triggers")]
    FS[("Private storage volume<br/>receipts · banners")]
    BK[("Encrypted backups")]
  end
  SFU["LiveKit SFU<br/>(external, optional)"]

  UI -->|HTTPS| Edge
  SIO -->|WSS /api/socket.io| Edge
  Edge -->|/api/*| BE
  Edge -->|everything else| FE
  FE -->|server-side rewrites /api| BE
  BE --> PG
  BE --> FS
  BE --> PDF
  BK -.pg_dump + tar.-> PG
  LK -->|WebRTC media| SFU
  BE -.mints room tokens.-> SFU
```

### Why this stack

| Concern | Choice | Reason |
|---|---|---|
| Frontend | Next.js + React + TypeScript + Tailwind | As recommended; SSR-capable, PWA-friendly, strong RTL support via `dir="rtl"` + logical utilities. |
| Backend | **Fastify** (TypeScript, modular plugins) instead of NestJS | The brief allows "NestJS or equivalent". Fastify gives the same modular structure with less framework magic, explicit SQL, and very fast cold starts. Each business domain is one plugin module. |
| Database | PostgreSQL 16 | Row locks, SERIALIZABLE transactions, partial unique indexes, deferrable constraints and triggers are used to make financial invariants *database-enforced*, not just application-enforced. |
| Real-time | Socket.IO on the backend process | Server-authoritative draw state, aggregate collection updates, notifications. Rooms are joined only after a server-side membership check. |
| Background jobs | In-process scheduler guarded by a PostgreSQL advisory lock | Only one instance runs jobs at a time without needing Redis. Redis is **not required** in this release (see §7). |
| Files | Private volume, random keys, magic-byte validation | Never web-served; streamed only through authorised endpoints. Interface is small enough to swap for S3-compatible private buckets. |
| PDF | Headless Chromium rendering HTML with an embedded Arabic font (Cairo) | Correct Arabic shaping and RTL layout, which PDF libraries such as PDFKit do not handle reliably. |

## 2. Backend module map

```
backend/src
├── server.ts            boot: migrate → HTTP → Socket.IO → jobs
├── app.ts               Fastify instance, security plugins, CSRF hook, error mapping, route registration
├── socket.ts            authenticated Socket.IO server and room authorisation
├── jobs.ts              scheduled work (ad scheduling, overdue marking, vote closing, reminders)
├── config.ts            environment configuration (fails fast in production)
├── db/                  migrate.ts, seed.ts, migrations/*.sql
├── lib/                 db (pool, tx), money, crypto, rng (verifiable draw), storage, pdf,
│                        adpricing, audit, notify, realtime, http (guards), errors, time, multipart
└── modules/
    ├── auth.ts          register, login, logout, verify, reset, profile
    ├── associations.ts  super-admin CRUD, activation (roster lock), dashboards, announcements
    ├── membership.ts    invitations, applications, member management
    ├── payments.ts      obligations, submissions, evidence, review, outstanding, reminders
    ├── draws.ts         full & monthly draw engine, live session view, verification bundle
    ├── governance.ts    swap requests, voting sessions, ballots, tally
    ├── payouts.ts       payout proposals, disbursements, recipient confirmations
    ├── ads.ts           advertisers, sizes, placements, rate cards, ads, contracts, invoices, collections, serving, analytics
    ├── reports.ts       association & advertising reports (JSON / CSV / XLSX / PDF), invoice PDF
    ├── notifications.ts in-app notifications, push subscriptions
    ├── platform.ts      platform dashboard, users, settings, audit log, system status
    └── live.ts          LiveKit room-token issuance for draw broadcasts
```

Every association-scoped handler starts with `requireMembership(db, user, associationId, 'member' | 'admin')`. Non-members receive **404** (not 403) so the existence of other tenants' data is not revealed.

## 3. Data model (ERD)

All money columns are `BIGINT` **minor units** (1 LYD = 1000 dirham). API values are decimal strings with three decimals (e.g. `"9700.000"`).

```mermaid
erDiagram
  users ||--o{ sessions : has
  users ||--o{ verification_codes : has
  users ||--o{ memberships : holds
  users ||--o{ membership_applications : submits
  associations ||--o{ memberships : has
  associations ||--o{ membership_applications : receives
  memberships ||--o{ participation_slots : owns
  associations ||--o{ participation_slots : has
  associations ||--o{ rounds : has
  participation_slots |o--o| rounds : "recipient of (unique, deferrable)"
  rounds ||--o{ contributions : has
  participation_slots ||--o{ contributions : owes
  contributions ||--o{ payment_submissions : receives
  payment_submissions ||--o{ payment_evidence : has
  associations ||--o{ financial_ledger : "append-only postings"
  associations ||--o{ draw_sessions : has
  draw_sessions ||--o{ draw_results : "append-only"
  associations ||--o{ swap_requests : has
  swap_requests |o--o| voting_sessions : "decided by"
  voting_sessions ||--o{ votes : "append-only, 1 per user"
  rounds ||--o{ schedule_changes : history
  rounds ||--o{ payout_proposals : has
  payout_proposals ||--o| disbursements : "executed as"
  disbursements ||--o| receipt_confirmations : "confirmed by recipient"
  users ||--o{ notifications : receives
  associations ||--o{ announcements : has
  users ||--o{ audit_logs : "actor (append-only)"

  advertisers ||--o{ advertisements : books
  ad_placements ||--o{ advertisements : "shown in"
  ad_placements ||--o{ ad_rate_cards : priced
  ad_banner_sizes ||--o{ ad_rate_cards : priced
  advertisements ||--o{ ad_contracts : "frozen versions (append-only)"
  ad_contracts ||--o{ ad_invoices : billed
  ad_invoices ||--o{ ad_collections : "append-only"
  advertisements ||--o{ ad_daily_stats : "aggregate counters"
```

Mapping to the requested core entities: Users, Roles (`users.is_super_admin` + `memberships.role`), Associations, Memberships, MembershipApplications, ParticipationSlots, Rounds, Contributions, PaymentSubmissions, PaymentEvidence, FinancialLedger, DrawSessions, DrawResults, SwapRequests, VotingSessions, Votes, PayoutProposals, Disbursements, ReceiptConfirmations, Notifications, Advertisers, Advertisements, AdvertisingPlacements (`ad_placements`), AdvertisingRateCards (`ad_rate_cards`), AdvertisingContracts (`ad_contracts`), AdvertisingInvoices, AdvertisingCollections, AuditLogs. Additional: `ad_banner_sizes`, `ad_daily_stats`, `schedule_changes`, `announcements`, `push_subscriptions`, `platform_settings`, `message_outbox`, `job_runs`.

### Database-enforced invariants

| Invariant | Mechanism |
|---|---|
| A contribution can never be over-credited | `CHECK (amount_paid_minor <= amount_due_minor)` + row lock during approval |
| A payment can be posted to the ledger only once | `UNIQUE (entry_type, source_table, source_id)` on `financial_ledger` |
| Ledger, audit log, draw results, votes, ad contracts, ad collections are immutable | `BEFORE UPDATE OR DELETE` trigger `forbid_mutation()` |
| One full draw per association; one monthly draw per round | partial unique indexes on `draw_sessions` (ignoring cancelled sessions) |
| A slot is drawn once; a round is drawn once | `UNIQUE (association_id, slot_id)` and `UNIQUE (association_id, round_no)` on `draw_results` |
| A slot is the recipient of at most one round | `UNIQUE (association_id, recipient_slot_id) DEFERRABLE INITIALLY DEFERRED` (lets swaps commit atomically) |
| One vote per member per session | `UNIQUE (voting_session_id, user_id)` |
| One open payout proposal per round; one disbursement per proposal; one confirmation per disbursement | partial unique index / `UNIQUE` columns |
| One active administrator per association | partial unique index on `memberships` |
| Advertising invoice collected ≤ total | `CHECK (collected_minor <= total_minor)` |
| Ad end after start, discount ≤ gross + charges | `CHECK` constraints |
| Advertising funds separated from association funds | no foreign keys or shared tables between the two domains (tested) |

## 4. Financial correctness approach

* **Fixed precision**: `bigint` minor units in both PostgreSQL and TypeScript (`BigInt`). The pg driver is configured to return `int8` as strings; no value ever passes through a JS `number`.
* **Transactions + row locks**: every money-moving operation runs inside `BEGIN … COMMIT` and takes `SELECT … FOR UPDATE` on the rows it changes (submission, contribution, round, invoice). Draw execution runs at `SERIALIZABLE`.
* **Idempotency keys**: payment submissions, draw creation and advertising collections accept an `Idempotency-Key` header; a replay returns the original record.
* **Derived balances**: round state (`expected`, `collected`, `disbursed`, `confirmed`, `available`, `remainingEntitlement`, `uncollected`) is computed from source tables each time, never cached.
* **Ledger reconciliation**: contributions post positive entries, disbursements post negative entries; a fully settled round sums to zero (tested).

## 5. Draw integrity design

1. The admin creates a session (scheduled). Nothing random happens yet.
2. On **start**, inside one SERIALIZABLE transaction holding row locks, the server:
   * snapshots eligible participants (exact JSON text stored and SHA-256 hashed),
   * draws a fresh 256-bit seed from the OS CSPRNG (`crypto.randomBytes`),
   * derives the order with an HMAC-SHA256 counter stream + rejection sampling (unbiased) + Fisher–Yates,
   * writes `draw_results` (append-only), assigns `rounds.recipient_slot_id`, records `schedule_changes`,
   * stores `verification_ref = SHA-256(session | snapshotHash | seed | resultOrder)` and audit events.
3. Reveal timing (`reveal_starts_at`, `reveal_interval_ms`) is stored. The API and Socket.IO expose **only** results whose reveal time has passed — the host sees no more than viewers. The browser animation merely displays these results.
4. After completion the seed is published in a verification bundle; anyone can recompute the order (tested in `test/draws.test.ts`).

## 6. Real-time design

| Room | Joined when | Carries |
|---|---|---|
| `user:<id>` | on authenticated connect | private notifications |
| `assoc:<id>` | `association:join` after membership check | aggregates only: collection totals, draw events, vote updates |
| `assoc-admin:<id>` | same, if role = admin | payment-queue changes |
| `draw:<sid>` | `draw:join` after membership check | viewer counts; ack returns authoritative session state (late join / reconnection) |

Live **data** synchronisation (Socket.IO, server-authoritative, implemented and tested) is deliberately separate from live **video** (WebRTC via an SFU, optional). See [LIVE_VIDEO.md](LIVE_VIDEO.md).

## 7. Scalability notes

* The backend is stateless except for in-process Socket.IO rooms and reveal timers. To run several backend replicas, add the Socket.IO Redis adapter (`@socket.io/redis-adapter`) — clients already re-fetch authoritative state, so missed events are harmless. Jobs are already safe across replicas (advisory lock).
* Redis was listed in the recommended stack for cache/jobs; this release does not need it, which removes one stateful dependency. It becomes necessary only for multi-replica Socket.IO fan-out.
* Hot paths are indexed (`contributions(user_id, association_id)`, `payment_submissions(association_id, status)`, `ads_serving_idx`, `notifications(user_id, created_at)`).

## 8. Internationalisation readiness

* All user-facing backend messages are Arabic strings at the edge (`AppError` messages, notification text, report labels). Error **codes** are stable English identifiers, so a future English locale can map codes → translations on the client.
* `users.locale` exists (default `ar`). The frontend keeps copy in components and uses `dir`/`lang` on `<html>`, ready for an `en` dictionary.
