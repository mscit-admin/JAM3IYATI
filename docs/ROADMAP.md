# Development & Testing Roadmap

> Deliverable J. Status of each of the 13 requested phases in this delivery, and what comes next. Status labels: **IMPLEMENTED** (code exists and automated tests ran), **IMPLEMENTED – NOT TESTED** (code exists, no executed test), **DESIGNED ONLY**, **BLOCKED**.

| Phase | Scope | Status | Evidence |
|---|---|---|---|
| 1 | Architecture, requirements, design system, schema | IMPLEMENTED | `docs/ARCHITECTURE.md`, `docs/WORKFLOWS.md`, `backend/src/db/migrations/*.sql`, frontend `src/components/ui` |
| 2 | Authentication, roles, isolation, membership registration | IMPLEMENTED | `test/auth-isolation.test.ts` (14 tests) |
| 3 | Association management & dashboards | IMPLEMENTED | same + `payments.test.ts` aggregate dashboard checks |
| 4 | Contribution payments, receipts, financial tracking | IMPLEMENTED | `test/payments.test.ts` (7 tests) |
| 5 | Full & monthly draw engines | IMPLEMENTED | `test/draws.test.ts` (8 tests) |
| 6 | Real-time draw sync / live broadcasting | Sync: IMPLEMENTED · Video: IMPLEMENTED – NOT TESTED (token issuance tested; no SFU available) | `draws.test.ts [QA-11]`, `live.test.ts`, `docs/LIVE_VIDEO.md` |
| 7 | Swap requests & voting | IMPLEMENTED | `test/governance-payouts.test.ts` |
| 8 | Partial payouts & recipient confirmations | IMPLEMENTED | `governance-payouts.test.ts` |
| 9 | Advertising management & scheduling | IMPLEMENTED | `test/ads.test.ts` |
| 10 | Ad pricing, invoices, collections | IMPLEMENTED | `ads.test.ts`, `reports-backup.test.ts` |
| 11 | Reports, notifications, PWA | Reports & in-app notifications: IMPLEMENTED · Web Push sending: DESIGNED ONLY (subscription storage implemented) · PWA: see frontend report | `reports-backup.test.ts` |
| 12 | Security audit, automated tests, mobile tests, performance | Automated backend + frontend tests: IMPLEMENTED · External pentest & load test: not done | `docs/SECURITY.md`, `docs/IMPLEMENTATION_REPORT.md` |
| 13 | Deployment, docs, release verification | Compose/Caddy/env: written & validated · full image build: BLOCKED in sandbox (package mirror) | `deploy/`, `docs/OPERATIONS.md` |

## Next actions (recommended order)

1. **Business sign-off** on the default voting policy and partial-payout minimum (`docs/PERMISSIONS.md`).
2. **CI pipeline**: run `npm test` (backend, with a PostgreSQL service), frontend `npm run build` + Playwright, `npm audit`, Docker image build; block merges on failure.
3. **SMS provider** integration for verification/reset codes (worker draining `message_outbox`).
4. **Web Push sender** (VAPID) for the stored subscriptions.
5. **LiveKit** deployment and execution of the V1–V7 test plan in `LIVE_VIDEO.md`.
6. **Super-admin MFA** (TOTP) and upload malware scanning.
7. **Load test** (k6): 500 concurrent viewers on one live draw; 50 payment submissions/min.
8. **External penetration test** before handling real money.
9. **English locale** using the stable error codes and a frontend dictionary.
10. Multi-replica backend with the Socket.IO Redis adapter when traffic requires it.
