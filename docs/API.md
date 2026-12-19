# API Reference

> Deliverable 6. Base path `/api`. 113 endpoints. Source of truth: `backend/src/modules/*.ts` (zod schemas define every body/query).

## Conventions

* **Auth**: session cookie `j3_session` (HttpOnly) set by `/auth/login` and `/auth/register`. Send requests with `credentials: 'include'`.
* **CSRF**: every non-GET request must include `X-Requested-With: jam3iyati`; cross-origin requests from origins not in `CORS_ORIGINS` are refused.
* **Money**: decimal strings with up to 3 decimals in requests (`"9700"`, `"12.500"`); responses always use 3 decimals (`"9700.000"`). Currency LYD unless the association specifies otherwise.
* **Dates**: `YYYY-MM-DD` for calendar dates; ISO-8601 with offset for timestamps. Business dates use Africa/Tripoli.
* **Idempotency**: `Idempotency-Key: <uuid>` on payment submission, draw creation and ad collections. Replays return `200` with the original record and `idempotent: true`.
* **Uploads**: `multipart/form-data`; images JPEG/PNG/WebP/HEIC (+ PDF for receipts), ≤ 8 MB by default.
* **Errors**: `{ "error": { "code": "STABLE_CODE", "message": "رسالة عربية", "details"?: [{ "path", "message" }] } }`.
  `400` validation · `401` not signed in · `403` role not allowed · `404` not found **or other tenant** · `409` business-rule conflict (duplicate, wrong state, over-credit) · `413` file too large · `423` account locked · `429` rate limited · `503` optional service not configured.

## Auth & profile

| Method | Path | Who | Purpose |
|---|---|---|---|
| POST | /auth/register | public | `{fullName, phone, email?, password, confirmPassword}` → user + session; queues verification code |
| POST | /auth/login | public | `{phone, password}` |
| POST | /auth/logout · /auth/logout-all | user | revoke current / all sessions |
| GET | /auth/me | user | current user |
| POST | /auth/verify · /auth/verify/resend | user | 6-digit phone verification |
| POST | /auth/password/forgot · /auth/password/reset | public | reset via one-time code (no enumeration) |
| PATCH | /auth/profile | user | `{fullName?, email?}` |
| POST | /auth/password/change | user | `{currentPassword, password, confirmPassword}` (revokes other sessions) |

## Platform administration (super admin)

| Method | Path | Purpose |
|---|---|---|
| GET | /admin/dashboard | platform KPIs and recent activity |
| GET/POST | /admin/associations | list (filter `status`, `search`) / create (`name, description, contribution, currency, slotsCount, startDate, dueDay, drawMethod, capacity, votingPolicy, partialPayoutPolicy, notes, adminUserId, adminSlots, status`) |
| GET/PATCH | /admin/associations/:id | details / edit (financial fields locked after activation) |
| POST | /admin/associations/:id/status | `{status, reason}` (validated transitions) |
| POST | /admin/associations/:id/admin | `{userId}` assign / replace administrator |
| GET/POST | /admin/users | list/search / create with one-time temporary password |
| POST | /admin/users/:id/status | `{status: active|suspended}` (suspension revokes sessions) |
| POST | /admin/users/:id/super-admin | `{grant}` (cannot remove the last super admin) |
| GET/PATCH | /admin/settings | platform settings |
| GET | /admin/audit | audit log (filters `associationId`, `action`, `beforeId`) |
| GET | /admin/system | DB size, migrations, configured integrations, backup strategy |

## Associations, membership & dashboards

| Method | Path | Who | Purpose |
|---|---|---|---|
| GET | /me/associations | user | my associations + my applications |
| GET | /me/dashboard | user | personal dashboard: associations I manage (with admin queues) and participate in, my dues/overdue/paid, my turns, actions waiting for me (votes, payout proposals, receipt confirmations, swap consents, draws) |
| GET | /invitations/:code | user | invitation preview (name and terms only) |
| POST | /applications | user | `{inviteCode, message?}` |
| POST | /applications/:appId/cancel | applicant | cancel pending application |
| GET | /associations/:id | member / super | dashboard (aggregate); managers and platform admins get an extra `admin` block and `inviteCode`; `platformView: true` when a platform admin views an association they don't manage |
| GET | /associations/:id/rounds | member | schedule with recipients and swap markers |
| GET | /associations/:id/members | member | names/roles (admins also get phone/e-mail) |
| PATCH | /associations/:id/members/:membershipId | admin | `{slots}` or `{remove: true}` before roster lock |
| GET | /associations/:id/applications | admin | applications (filter `status`) |
| POST | /associations/:id/applications/:appId/decision | admin | `{decision: approve|reject, note?, slots}` |
| POST | /associations/:id/registration | admin / super | `{open}` |
| POST | /associations | any user | create own association (same body as the platform endpoint, without `adminUserId`; `adminSlots` = my shares). Creator becomes manager. 403 if the platform switch is off, 409 `ASSOCIATION_LIMIT` above the per-user limit |
| PATCH | /associations/:id | manager / super | edit settings (financial fields frozen after activation) |
| POST | /associations/:id/admin | manager / super | hand over management: `{userId}` of a member, or `{phone}` of any registered user |
| POST | /associations/:id/activate | admin / super | lock roster, generate slots/rounds/obligations |
| POST | /associations/:id/announcements | admin | `{title, body, notify}` |

## Contributions & payments

| Method | Path | Who | Purpose |
|---|---|---|---|
| GET | /associations/:id/my-contributions | member | my obligations + totals |
| GET | /associations/:id/my-payments | member | my submissions |
| POST | /associations/:id/contributions/:cid/payments | owner | multipart: `amount, paymentDate, method (bank_transfer|bank_deposit|cash|card|other), bankName?, transferRef?, notes?` + `receipt` file(s) (required unless cash) |
| POST | /associations/:id/payments/:pid/respond | owner | answer a clarification request (note + optional file) |
| GET | /associations/:id/payments | admin | queue (`status=pending|submitted|under_review|approved|rejected|clarification_requested`) |
| GET | /associations/:id/payments/:pid | owner / admin | submission + obligation |
| GET | /associations/:id/payments/:pid/evidence/:eid | owner / admin | private receipt stream (audited) |
| POST | /associations/:id/payments/:pid/review | admin | `{action: start_review|approve|reject|clarify, note}` |
| GET | /associations/:id/outstanding | admin | member-level unpaid obligations (`roundNo?`) |
| PATCH | /associations/:id/contributions/:cid | admin | `{adminNote?, disputed?}` |
| POST | /associations/:id/reminders | admin | private reminders (`contributionIds?`) |

## Draws & live

| Method | Path | Who | Purpose |
|---|---|---|---|
| GET | /associations/:id/draws | member | session history (server-authoritative views) |
| POST | /associations/:id/draws | admin | `{drawType: full|monthly, roundNo?, scheduledAt?, countdownSeconds, revealIntervalMs}` |
| GET | /associations/:id/draws/:sid | member | live view: `phase` (waiting/countdown/revealing/done/cancelled), `serverNow`, revealed `results`, participants |
| POST | /associations/:id/draws/:sid/start | admin | execute draw (once) |
| POST | /associations/:id/draws/:sid/cancel | admin | only before execution |
| GET | /associations/:id/draws/:sid/verification | member | seed, snapshot text/hash, results, algorithm |
| GET | /live/config | user | is video broadcasting configured |
| POST | /associations/:id/draws/:sid/live-token | member | LiveKit room token (admin: publish; member: subscribe) — 503 if not configured |

Socket.IO (`path: /api/socket.io`, cookie auth). Client → server: `association:join(associationId, ack)`, `draw:join({associationId, sessionId}, ack → {ok, session, viewers})`. Server → client: `notification`, `collection:updated`, `payments:changed` (admins), `draw:scheduled|started|reveal|completed|cancelled|viewers`, `voting:opened|updated`, `association:updated`.

## Swaps & voting

| Method | Path | Who | Purpose |
|---|---|---|---|
| GET/POST | /associations/:id/swaps | member | list (own + public) / request `{myRoundNo, targetRoundNo, reason}` |
| POST | /associations/:id/swaps/:sid/consent | target member | `{accept}` |
| POST | /associations/:id/swaps/:sid/cancel | requester | before voting |
| POST | /associations/:id/swaps/:sid/review | admin | `{approve, note?}` → opens vote |
| GET/POST | /associations/:id/votes | member / admin | list / create general proposal `{title, description?, durationHours?}` |
| GET | /associations/:id/votes/:vid | member | details, my vote, tally after close |
| POST | /associations/:id/votes/:vid/ballot | eligible member | `{choice: approve|reject|abstain}` |
| POST | /associations/:id/votes/:vid/close | admin | close & apply outcome |

## Payouts

| Method | Path | Who | Purpose |
|---|---|---|---|
| GET | /associations/:id/payouts | admin (all) / member (own rounds) | round states + proposals |
| GET | /associations/:id/rounds/:roundNo/payout | admin / recipient | state; admin also gets `outstanding` |
| POST | /associations/:id/rounds/:roundNo/proposals | admin | `{amount, note?}` → kind full/partial/settlement |
| POST | /associations/:id/proposals/:pid/respond | recipient | `{accept, note?}` |
| POST | /associations/:id/proposals/:pid/cancel | admin | cancel open proposal |
| POST | /associations/:id/proposals/:pid/disburse | admin | `{method: bank_transfer|cash|cheque|other, reference?, disbursedAt?}` |
| POST | /associations/:id/disbursements/:did/confirm | recipient | multipart `amountReceived, note?, isDispute?` + `evidence` file |
| GET | /associations/:id/disbursements/:did/evidence | admin / recipient | private file |

## Reports

| Method | Path | Who | Purpose |
|---|---|---|---|
| GET | /associations/:id/reports | member | keys available to the caller |
| GET | /associations/:id/reports/:key?format=json|csv|xlsx|pdf | per key | `summary, members, contributions(roundNo), member-history(userId for admins), outstanding, draws, votes, swaps, partial-payouts, confirmations, settlement, audit` |
| GET | /admin/reports/ads/:key?format=… | super | `advertisers, campaigns, active, expired, invoices, collections, outstanding, by-method, monthly, annual` |
| GET | /admin/invoices/:id/pdf | super | printable Arabic invoice PDF |

## Advertising (super admin)

| Method | Path | Purpose |
|---|---|---|
| GET/POST | /admin/advertisers | directory with invoiced/collected/outstanding · create |
| GET/PATCH | /admin/advertisers/:id | details with ads, invoices, collections history · edit |
| POST/GET | /admin/advertisers/:id/logo | upload / view logo |
| GET | /admin/ads/config | sizes, placements, rate cards |
| PUT | /admin/ads/sizes/:code | create/update banner size |
| PUT | /admin/ads/rate-cards | `{placement, sizeCode, pricingUnit, unitPrice, isActive}` |
| POST | /admin/ads/quote | live calculation: `{placement, sizeCode, startsAt, endsAt, pricingUnit, partialPolicy, unitPrice?, discount, charges}` |
| GET/POST | /admin/ads | list (`status`, `advertiserId`) / create draft |
| GET/PATCH | /admin/ads/:id | details (contracts, invoices, stats) / edit (financial fields only while draft) |
| POST | /admin/ads/:id/banner | upload banner image |
| POST | /admin/ads/:id/approve | freeze contract v1, schedule |
| POST | /admin/ads/:id/amend | new contract version `{startsAt?, endsAt?, unitPrice?, discount?, charges?, partialPolicy?, reason}` |
| POST | /admin/ads/:id/status | `{action: pause|resume|cancel}` |
| POST | /admin/ads/:id/renew | clone into a new draft for `{startsAt, endsAt}` |
| POST | /admin/ads/:id/invoices | issue invoice for the uninvoiced contract amount |
| GET | /admin/invoices · /admin/invoices/:id | list · detail with collections |
| POST | /admin/invoices/:id/void | `{reason}` (only without collections) |
| POST | /admin/invoices/:id/collections | `{amount, collectedOn, method: cash|bank_deposit|bank_transfer|visa|other, reference?, collectedBy, notes?}` |
| GET | /admin/collections | all collections |
| GET | /admin/ads/analytics | campaigns, contracted/collected/outstanding, revenue by advertiser/method/month/year, impressions, clicks, CTR |
| GET | /ads/serve?placement= | any user: one active ad for a placement (time-checked), counts an impression |
| GET | /ads/:id/banner | banner image |
| POST | /ads/:id/click | counts a click, returns destination URL |

## WhatsApp Business (see docs/WHATSAPP.md)

| Method | Path | Who | Purpose |
|---|---|---|---|
| GET | /whatsapp/config | user | `{enabled}` |
| POST | /associations/:id/invitations/whatsapp | manager / platform admin | `{phones: string[]}` (≤50) → template invitations with «انضم الآن» button; per-number results |
| GET | /associations/:id/invitations/whatsapp | manager / platform admin | sent-invitation log with delivery status |
| GET/POST | /whatsapp/webhook | Meta | verification handshake / signed delivery-status updates |

## Verification codes (platform admin; no SMS provider)

| Method | Path | Purpose |
|---|---|---|
| GET | /admin/verification-codes | valid, unused verification / reset codes with user name and phone (audited) |
| POST | /admin/users/:id/verification-code | `{purpose: verify_phone|reset_password}` → issues a new 60-minute code, returned once (audited) |
| POST | /admin/users/:id/verify-phone | mark the phone verified without a code (audited, user notified) |

## Plans & subscriptions

| Method | Path | Who | Purpose |
|---|---|---|---|
| GET | /me/plan | user | current plan, subscription dates, usage, catalogue, support phone |
| GET/POST | /admin/plans | platform admin | catalogue / create plan (`code, name, description, maxOpenAssociations, maxSlotsPerAssociation, whatsappInvitesPerMonth, liveVideo, price (null = by agreement), period, isActive, sortOrder`; null limit = unlimited) |
| PATCH | /admin/plans/:id | platform admin | edit limits/prices (applies to current subscribers immediately) |
| GET | /admin/subscriptions | platform admin | subscriptions (+ `userId` filter) and plan revenue |
| POST | /admin/subscriptions | platform admin | `{userId, planId, quantity, startsOn?, endsOn?, notes?, payment?: {amount, paidOn, method, reference?, notes?}}` — replaces the user's active subscription, notifies them |
| POST | /admin/subscriptions/:id/cancel | platform admin | cancel (user returns to the free plan) |

Plan-limit errors: `409 PLAN_LIMIT_ASSOCIATIONS`, `PLAN_LIMIT_SLOTS`, `PLAN_LIMIT_WHATSAPP`, `TARGET_PLAN_LIMIT` (hand-over target at their limit); live-token returns `canPublish: false` + `broadcastBlocked` when the manager's plan lacks video.

## Notifications

| Method | Path | Purpose |
|---|---|---|
| GET | /notifications | latest 50 (`before`, `unreadOnly`) + unread count |
| POST | /notifications/read | `{ids}` or `{all: true}` |
| GET | /push/config | whether Web Push is configured, VAPID public key |
| POST | /push/subscribe | store a PushSubscription |
