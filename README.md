# جمعيتي | Jam3iyati

Arabic-first, mobile-first platform for managing rotating savings associations (جمعيات / ROSCA), with a separate commercial advertising, invoicing and collection module.

| | |
|---|---|
| Frontend | `frontend/` — Next.js 15, React 19, TypeScript, Tailwind, PWA, RTL, light/dark |
| Backend | `backend/` — Fastify, TypeScript, PostgreSQL 16, Socket.IO |
| Deploy | `deploy/` — Docker Compose, Caddy (HTTPS), encrypted backups |
| Docs | `docs/` — architecture, permissions, workflows, API, security, live video, operations, roadmap, Arabic user guides, final report |

## Quick start (development)

```bash
# backend (needs PostgreSQL; see docs/OPERATIONS.md)
cd backend && npm ci
DATABASE_URL=postgres://jam3iyati:devpass@localhost:5432/jam3iyati_dev npm run migrate
DEMO_PASSWORD='choose-one' npm run seed -- --demo
npm run dev                      # :4000

# frontend
cd frontend && npm ci && npm run dev   # :3000
```

**Server deployment:** `sudo ./deploy/install.sh` — see [docs/DEPLOY_PUBLIC_IP.md](docs/DEPLOY_PUBLIC_IP.md).

Tests: `cd backend && npm test` (54 tests, needs a `*_test` database) · `cd frontend && npx playwright test` (needs both servers).

Start with [docs/IMPLEMENTATION_REPORT.md](docs/IMPLEMENTATION_REPORT.md) for what is implemented, tested, and still open.
