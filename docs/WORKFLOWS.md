# Business Workflows

> Deliverables E (financial workflows), F (draw), G (voting & swap), H (advertising), I (advertising invoice & collection).
> Each diagram matches the implemented state machine; the endpoint performing each transition is noted.

## E1. Membership

```mermaid
stateDiagram-v2
  [*] --> pending: POST /applications (invite code)
  pending --> approved: admin decision approve (slots)
  pending --> rejected: admin decision reject (note)
  pending --> cancelled: applicant cancels
  approved --> [*]: membership active (can see association)
  rejected --> [*]
  cancelled --> [*]
```

Association lifecycle: `draft → registration_open → registration_closed → active (roster locked: slots, rounds and obligations generated) → completed (all rounds settled) → archived`; `active ⇄ suspended`. Activation requires the sum of member slots to equal `slots_count`.

## E2. Contribution & payment

```mermaid
sequenceDiagram
  autonumber
  participant M as Member (phone)
  participant API as Backend
  participant DB as PostgreSQL
  participant A as Association admin
  M->>API: POST contributions/:cid/payments (amount, date, method, receipt photo, Idempotency-Key)
  API->>API: sniff file magic bytes, store privately (random key)
  API->>DB: lock contribution · check amount + pending ≤ remaining · insert submission + evidence
  API-->>A: notification + admin socket event
  A->>API: GET receipt (authorised stream, audited)
  alt approve
    A->>API: review {approve}
    API->>DB: lock submission & contribution · amount ≤ remaining · ledger posting (unique) · amount_paid += amount
    API-->>M: "تم اعتماد دفعتك"
    API-->>Members: collection:updated (aggregate only)
  else reject / clarify
    A->>API: review {reject|clarify, note}
    API-->>M: notification with reason
    M->>API: respond (note + new receipt) → back to submitted
  end
```

Contribution status is derived: `fully_paid` if paid = due; else `under_review` / `payment_submitted` if a submission is pending; else `overdue` if past due; else `partially_paid` / `unpaid`. `disputed` is set manually by the admin.

## E3. Payout, partial payout & settlement

```mermaid
flowchart TD
  S[Round due · recipient known] --> C{collected ≥ expected?}
  C -- yes --> F[Admin proposes FULL payout<br/>kind=full, auto-accepted]
  C -- no --> R[Admin privately reviews who owes<br/>GET rounds/:n/payout]
  R --> P[Admin proposes PARTIAL = available<br/>≥ policy minimum, ≤ collected]
  P --> N[Recipient notified]
  N --> D{Recipient decision}
  D -- reject --> W[Wait for more collection / new proposal]
  D -- accept --> X[Admin records disbursement<br/>ledger −amount]
  F --> X
  X --> RC[Recipient confirms actual amount received<br/>+ evidence upload]
  RC --> Q{received = disbursed?}
  Q -- no --> DS[Dispute → admin notified → reconciliation<br/>recipient re-confirms]
  Q -- yes --> E{disbursed = expected?}
  E -- no --> O[Round stays partially_paid_out<br/>remaining entitlement stays OPEN]
  O --> L[Late member pays the shortfall → approved]
  L --> ST[Admin notified: settlement available<br/>proposes SETTLEMENT, auto-accepted]
  ST --> X
  E -- yes, all confirmed --> Z[Round settled]
```

Worked example (tested): expected 10,000 LYD; 9,700 collected → partial 9,700 accepted, disbursed, confirmed → round `partially_paid_out`, remaining entitlement **300** tied to the unpaid obligation → member pays 300 → settlement 300 disbursed & confirmed → round `settled`, ledger for the round sums to 0.

## F. Draw

```mermaid
stateDiagram-v2
  [*] --> scheduled: admin creates session (Idempotency-Key)
  scheduled --> cancelled: admin cancels (only before execution)
  scheduled --> live: admin starts → server executes atomically<br/>(snapshot, CSPRNG seed, results persisted)
  live --> completed: reveal schedule finished (server clock)
  completed --> [*]: verification bundle published
```

* **Full draw**: one session per association; all slots shuffled; reveal one name at a time with the assigned round.
* **Monthly draw**: one session per round, rounds in order; eligible = slots without an assigned round; one winner.
* Late joiners / reconnects receive the authoritative state (`draw:join` ack or `GET draws/:sid`) containing only results whose reveal time has passed.

## G. Swap & voting

```mermaid
sequenceDiagram
  autonumber
  participant A as Member A (requester)
  participant B as Member B (target)
  participant AD as Admin
  participant V as Eligible voters
  A->>API: POST swaps {myRoundNo, targetRoundNo, reason}
  Note over API: checks: A owns round, B owns target,<br/>no payout activity on either round, no open swap
  API-->>B: notification
  B->>API: consent {accept}
  API-->>AD: "طلب تبديل بانتظار المراجعة"
  AD->>API: review {approve}
  API->>API: open voting session with association policy (quorum, threshold, deadline, eligibility)
  API-->>V: voting_request
  V->>API: ballot approve/reject/abstain (one per member)
  Note over API: closes when all voted, deadline passes (job), or admin closes
  alt approved
    API->>DB: re-check rounds unchanged & unpaid · swap recipients (deferred unique) · schedule_changes · status applied
  else rejected / no quorum
    API->>DB: swap rejected with reason
  end
  API-->>A: result
  API-->>B: result
```

Original `draw_results` are never modified; the effective schedule lives in `rounds.recipient_slot_id` with full history in `schedule_changes`.

## H. Advertising lifecycle

```mermaid
stateDiagram-v2
  [*] --> draft: create (advertiser, placement, size, FROM/TO, unit, price, discount)
  draft --> draft: edit freely · live quote
  draft --> scheduled: approve contract (banner required) · start in future
  draft --> active: approve contract · start passed
  scheduled --> active: job / serving time check at start
  active --> paused: pause
  scheduled --> paused: pause
  paused --> active: resume (if within period)
  active --> expired: end time reached (serving stops immediately)
  scheduled --> cancelled
  active --> cancelled
  paused --> cancelled
  expired --> active: amendment extends period
  expired --> [*]: renew → new draft campaign
```

Approval freezes the commercial terms into `ad_contracts` v1 (append-only). Any later change to period, rate, discount or charges goes through **amend** with a mandatory reason → new contract version; rate-card changes never affect approved contracts.

Duration & pricing (tested): billable quantity is calendar-aware (hour, day, month, year in Africa/Tripoli time; month ends clamp, leap years handled) with a per-ad partial-period policy `round_up` (default) or `prorate`. `Gross = qty × unit price`, `Final = Gross − Discount + Charges`, `Remaining = Final − Collections`.

## I. Advertising invoice & collection

```mermaid
flowchart LR
  C1[Contract vN approved] --> I1[Issue invoice<br/>amount = contract total − already invoiced]
  I1 --> U[unpaid]
  U -->|collection < outstanding| PP[partially_paid]
  PP -->|collection = outstanding| FP[fully_paid]
  U -->|due date passed| OD[overdue]
  PP -->|due date passed| OD
  OD -->|collections| FP
  U -->|void, no collections| VD[void → re-issue]
  C2[Amendment raises total] --> I2[Supplementary invoice for the difference]
```

* Collections record method (cash, bank deposit, bank transfer, Visa, other — **recording only**, no payment processing), reference, collector and date; multiple partial collections allowed; `Idempotency-Key` supported.
* Over-collection is rejected (409). The authorised adjustment path is: void an invoice that has no collections and re-issue; an amendment cannot drop the contract total below what was already collected.
* Invoices render to printable Arabic PDFs (`GET /api/admin/invoices/:id/pdf`).
