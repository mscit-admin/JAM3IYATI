# Operations: Deployment, Configuration, Backup & Restore

> Deliverables 14 (Docker deployment configuration) and 15 (environment templates).

## 1. Local development

```bash
# PostgreSQL 16 running locally; create a role & databases
createuser -P jam3iyati            # password e.g. devpass (dev only)
createdb -O jam3iyati jam3iyati_dev
createdb -O jam3iyati jam3iyati_test

cd backend
npm ci
DATABASE_URL=postgres://jam3iyati:devpass@localhost:5432/jam3iyati_dev npm run migrate
DEMO_PASSWORD='choose-a-demo-password' npm run seed -- --demo   # optional realistic demo data (refused in production)
npm run dev                                                      # http://localhost:4000

cd ../frontend
npm ci
NEXT_PUBLIC_SOCKET_URL=http://localhost:4000 npm run dev        # http://localhost:3000 (rewrites /api → :4000)
```

Backend tests (they **drop and recreate** the schema of the database named in `TEST_DATABASE_URL`, which must end in `_test`):

```bash
cd backend && npm test          # vitest, real PostgreSQL, ~25 s
npm run typecheck
```

## 2. Production deployment (Docker Compose)

**Recommended:** `sudo ./deploy/install.sh` — interactive; asks for IP/domain, ports, DB credentials, super admin and certificate mode. Server with only a public IP: see [DEPLOY_PUBLIC_IP.md](DEPLOY_PUBLIC_IP.md).

Manual alternative:

```bash
cp .env.example deploy/.env     # fill every secret: openssl rand -hex 32 etc.
cd deploy
docker compose up -d --build
# create the first super administrator (no default account exists):
docker compose run --rm backend node dist/db/seed.js --super-admin
```

Services: `caddy` (TLS on 80/443, security headers, `/api/*` → backend incl. WebSockets, rest → frontend), `frontend` (Next.js), `backend` (Fastify, migrations run on start; disable with `MIGRATE_ON_START=false` when running migrations as a separate step), `db` (PostgreSQL 16, internal network only), `backup` (daily encrypted dumps).

Volumes: `pgdata` (database), `storage` (private receipts, banners — **must be backed up with the database**), `backups`, Caddy certificate data.

Scaling: run multiple `backend` replicas only after adding the Socket.IO Redis adapter (see ARCHITECTURE §7). Jobs are already single-run across replicas.

### Environment variables

See `.env.example`. Required in production: `DATABASE_URL` (built by compose), `APP_SECRET` (≥ 32 chars), `CORS_ORIGINS`, `POSTGRES_PASSWORD`, `BACKUP_PASSPHRASE`. Optional integrations (`SMS_PROVIDER`, `VAPID_*`, `LIVEKIT_*`) are reported in **Platform settings → System status**.

## 3. Backups

`deploy/scripts/backup.sh` → `pg_dump --format=custom` + tar of the storage volume, encrypted with AES-256-CBC (PBKDF2, 200k iterations) when `BACKUP_PASSPHRASE` is set, SHA-256 manifest, retention `RETENTION_DAYS` (default 30). The compose `backup` service runs it daily. Copy `/backups` off-host (object storage with versioning/immutability).

## 4. Restore

```bash
TARGET_DATABASE_URL=postgres://…/jam3iyati_restore \
BACKUP_DIR=/backups STAMP=20261016T020000Z STORAGE_DIR=/data/storage \
BACKUP_PASSPHRASE=… deploy/scripts/restore.sh
```

The script verifies the manifest checksums, decrypts, `pg_restore`s into an empty database and restores files. The round trip is covered by an automated test (`backend/test/reports-backup.test.ts › [QA-24]`), which also checks that append-only triggers survive.

Restore drill: monthly, restore the latest backup into a scratch database, run `SELECT count(*)` on key tables, and log the result.

## 5. Monitoring checklist

* `GET /api/health` (container healthcheck).
* Alert on 5xx rate, login failure spikes (`audit_logs.action = 'auth.login_failed'`), and `message_outbox.status = 'pending'` growth.
* Watch `ad_invoices.status = 'overdue'` and `contributions.status = 'overdue'` counts.

## 6. Known environment limitation during development

* Frontend image: built and smoke-tested (`/login` 200, manifest served).
* Backend image: Node build stage succeeded, but the runtime stage could not complete in the development sandbox because its egress policy blocks the Debian package mirror (`apt-get install chromium` returned 403). Build it in CI or on the target host.
* Compose file and Caddyfile validated (`docker compose config`, `caddy validate`). The full stack was not started end-to-end in Docker.
* `TRUST_PROXY` (default `loopback,uniquelocal`) controls which hops may set `X-Forwarded-For`; keep the backend reachable only through Caddy/Next on the private network.
