# Security Documentation

> Deliverable 12. Mapped to OWASP ASVS 4.0 Level 2 areas and the OWASP Top 10 (2021). "Tested" means an automated test in `backend/test` exercises the control.

## Controls

| Area (ASVS) | Control | Where | Tested |
|---|---|---|---|
| V2 Authentication | scrypt password hashing (N=2^17, r=8, p=1, 16-byte salt), NFKC normalisation, constant-time compare | `lib/crypto.ts` | ✅ |
| V2 | Password policy: ≥10 chars, letters + digits, confirmation | `modules/auth.ts` | ✅ |
| V2 | Account lockout 15 min after 5 failures; dummy hash on unknown user (timing); identical error for unknown phone / wrong password | `auth.ts` | ✅ |
| V2 | One-time codes: 6 digits, HMAC-stored, 15 min expiry, 5 attempts, single use | `auth.ts` | ✅ |
| V2 | Password reset does not reveal whether the phone exists; revokes all sessions | `auth.ts` | ✅ |
| V3 Session | Opaque 256-bit session token in `HttpOnly; SameSite=Lax; Secure (prod)` cookie; only HMAC stored server-side; expiry; logout & logout-all revoke | `auth.ts` | ✅ |
| V4 Access control | Role checks (`requireSuperAdmin`), tenant/object checks (`requireMembership`) on every association endpoint; 404 for foreign tenants; per-record ownership checks (evidence, payments, proposals, disbursements, swaps, votes) | all modules | ✅ |
| V4 | Socket.IO rooms joined only after server-side membership check; unauthenticated sockets rejected | `socket.ts` | ✅ |
| V4 | Super admin cannot act as member (no membership → 404); no impersonation feature | design | ✅ |
| V5 Validation | zod schemas on all bodies/queries/params; money regex with ≤3 decimals; dates; enums; length limits | all modules | ✅ |
| V5 | Parameterised SQL everywhere (`pg` placeholders); no string-built SQL from input | all modules | review |
| V5 | Output encoding: React escaping on the client; `escapeHtml` for server-rendered PDF HTML; CSV/XLSX formula-injection neutralisation | `lib/pdf.ts`, `reports.ts` | ✅ |
| V12 Ads | Banner images of draft/cancelled/expired ads are visible to the super admin only | `ads.ts` | ✅ |
| V12 Files | Magic-byte sniffing (JPEG/PNG/WebP/HEIC/PDF), size limits, random storage keys, private directory (0700/0600), never web-served, `nosniff`, `no-store`, attachment disposition for non-images; evidence access audited | `lib/storage.ts`, `payments.ts` | ✅ |
| V13 API | CSRF: custom header `X-Requested-With: jam3iyati` required on all state-changing requests + Origin allow-list + SameSite cookies + CORS allow-list | `app.ts` | ✅ |
| V11 Business logic | Row locks, SERIALIZABLE draws, unique constraints, idempotency keys, append-only triggers (ledger, audit, draw results, votes, ad contracts, ad collections) | DB + modules | ✅ |
| V7 Logging | Append-only `audit_logs` for every state change (actor, association, action, entity, data, IP); request logs redact cookies/authorization | `lib/audit.ts`, `app.ts` | ✅ |
| V7 Errors | Generic 500 message; no stack traces or SQL to clients; stable error codes | `app.ts` | review |
| V14 Config | Helmet: CSP `default-src 'none'` for API responses, `nosniff`, frame-ancestors none, HSTS in production; Caddy adds HSTS/X-Frame-Options/Referrer-Policy/Permissions-Policy | `app.ts`, `deploy/Caddyfile` | ✅ (API headers) |
| V14 | No default credentials: first super admin created from env; production refuses to start without `APP_SECRET` ≥32 chars and `DATABASE_URL`; demo seeding refused in production | `config.ts`, `seed.ts`, `server.ts` | review |
| Proxy trust | `X-Forwarded-For` honoured only from loopback/private-network hops (`TRUST_PROXY`), so clients cannot spoof their IP to evade rate limits or falsify audit IPs | `app.ts`, `config.ts` | ✅ |
| Rate limiting | Global 300/min/IP; 10/min on login/register/verify/reset; tighter limits on uploads, ballots, reminders | `app.ts`, modules | ✅ |
| V9 Transport | HTTPS via Caddy (automatic certificates), HSTS preload header | `deploy/` | not tested here |
| Backups | Encrypted (AES-256, PBKDF2 200k) `pg_dump` + storage tarball, SHA-256 manifest, retention; restore verified | `deploy/scripts` | ✅ |

## OWASP Top 10 mapping

| Risk | Mitigation |
|---|---|
| A01 Broken access control | tenant + object checks, 404 for foreign data, socket room auth, private file streaming |
| A02 Cryptographic failures | scrypt, HMAC-stored tokens, CSPRNG, TLS, encrypted backups |
| A03 Injection | parameterised SQL, zod validation, output encoding, CSV formula guard |
| A04 Insecure design | DB-enforced financial invariants, server-authoritative draw, consent workflows |
| A05 Security misconfiguration | strict headers, no defaults, env templates, fail-fast config |
| A06 Vulnerable components | lockfiles committed; run `npm audit` in CI (see Remaining items) |
| A07 Identification & auth failures | lockout, rate limits, session revocation, no enumeration |
| A08 Software & data integrity | append-only ledgers/results, verification bundle for draws, migration checksums via ordered SQL files |
| A09 Logging & monitoring failures | append-only audit log; structured request logs |
| A10 SSRF | the server never fetches user-supplied URLs; the PDF renderer blocks all non-`data:` requests |

## Privacy rules (payment privacy policy)

Unpaid member identities, individual balances, receipt images, bank details and admin notes are exposed only to (a) the member concerned and (b) the association administrator. Enforced in: dashboards (aggregate only), `/members` (no phones for members), `/outstanding`, `/payments`, evidence download, payout state (`outstanding` only for admins), reports (admin-only list), reminders (sent individually), and Socket.IO (`collection:updated` carries totals only). All of these are covered by `test/payments.test.ts › [QA-7]`.

Advertising analytics store only daily aggregate impressions/clicks per ad — no user identifiers, IPs or device data.

## Remaining security items (not done in this release)

1. **SMS delivery** of verification/reset codes needs a provider; codes are queued in `message_outbox` (status `no_provider`) and shown to platform admins on «رموز التفعيل» so they can hand them over (every view/issue is audited). Platform admins can therefore reset any user's password — appropriate for the platform owner, but protect admin accounts accordingly (strong passwords; MFA recommended). In development the API also returns the code (`EXPOSE_DEV_CODES`); this is disabled automatically when `NODE_ENV=production`.
2. **MFA for super administrators** (TOTP) is recommended before go-live.
3. **Malware scanning** of uploads (e.g. ClamAV) is not integrated; files are type-checked and never executed or served inline as HTML.
4. **Dependency scanning** (`npm audit`, Dependabot) and **SAST** should be wired into CI.
5. **External penetration test** has not been performed.
6. Web Push sending requires VAPID keys and a sender worker (subscriptions are stored; sending not implemented).
7. Secrets should be injected from a secret manager (Docker secrets / Vault) rather than a `.env` file in production.
