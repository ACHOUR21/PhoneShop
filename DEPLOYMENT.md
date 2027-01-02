# Smart ERP Multi-Business Platform — Production Deployment & Operations Guide

This guide covers deploying **PhoneShop Pro / Smart ERP** in both **Zero-Setup SQLite Mode** (single-server / local workshops) and **Production Scale Mode** (Docker Compose with **PostgreSQL 16**, **Redis 7**, and **Automated AES-256-CBC Encrypted Backups**).

---

## 1. Environment Variables

| Variable | Required | Description |
| --- | --- | --- |
| `DATABASE_URL` | Yes | SQLite (`file:/absolute/path/to/dev.db`) or PostgreSQL (`postgresql://user:pass@postgres:5432/phoneshop_erp?schema=public`). |
| `NEXTAUTH_URL` | Yes | Public canonical URL of the platform (e.g. `https://erp.yourdomain.dz`). |
| `NEXTAUTH_SECRET` | Yes | Strong random 32+ byte secret (`openssl rand -base64 32`). |
| `REDIS_URL` | Optional | Redis connection URI (`redis://redis:6379` or `rediss://...`). Falls back gracefully to in-memory cache/rate-limiting when unset. |
| `CRON_SECRET` | Recommended | Bearer token protecting `POST /api/cron/maintenance` (expiring quotes, overdue installments, batch expiry alerts, trial expiry). |
| `BACKUP_ENCRYPTION_KEY` | Recommended | Passphrase for AES-256-CBC (PBKDF2) encryption in `scripts/backup-db.sh` & `scripts/restore-db.sh`. |
| `CHARGILY_API_KEY` / `CHARGILY_SECRET_KEY` | Optional | Enables live Chargily Pay v2 Edahabia / CIB checkout & HMAC-verified webhooks. |
| `CHARGILY_MODE` | Optional | `test` (default) or `live`. |
| `RESEND_API_KEY` or `SMTP_WEBHOOK_URL` | Optional | Enables real invoice email dispatch (`POST /api/sales/[id]/send-email`). When unset, the API honestly returns HTTP 422 (`configured: false`). |
| `SMTP_FROM` | Optional | Sender address for outgoing invoice emails (e.g. `facturation@yourdomain.dz`). |
| `SAAS_CCP_ACCOUNT` / `SAAS_BARIDIMOB_RIP` | Optional | Displayed in `/billing` for manual Algerian CCP / BaridiMob transfer subscriptions. |

---

## 2. Production Scale Deployment (Docker Compose + PostgreSQL 16 + Redis 7)

1. **Generate secrets and configure `.env`:**
   ```bash
   export NEXTAUTH_SECRET="$(openssl rand -base64 32)"
   export POSTGRES_PASSWORD="$(openssl rand -hex 20)"
   export BACKUP_ENCRYPTION_KEY="$(openssl rand -base64 24)"
   export CRON_SECRET="$(openssl rand -hex 24)"
   ```

2. **Prepare PostgreSQL Prisma schema (when switching from SQLite):**
   ```bash
   npx prisma validate --schema=prisma/schema.postgresql.prisma
   npx prisma db push --schema=prisma/schema.postgresql.prisma
   ```

3. **Launch the full production stack:**
   ```bash
   docker compose -f docker-compose.prod.yml up -d --build
   ```

4. **Verify live health & run E2E smoke suite:**
   ```bash
   curl -fsS http://127.0.0.1:3000/api/health
   BASE_URL=http://127.0.0.1:3000 npm run test:e2e
   ```

---

## 3. Standalone SQLite Launch (Single VM / Workshop Server)

> **Important:** Next.js standalone builds (`node .next/standalone/server.js`) change the working directory to `.next/standalone`. Always pass an **absolute path** for SQLite `DATABASE_URL`.

```bash
npm run build
DATABASE_URL="file:$(pwd)/dev.db" HOSTNAME=0.0.0.0 PORT=3000 NODE_ENV=production node .next/standalone/server.js
```

---

## 4. Automated Encrypted Backup & Restore Runbook

### Manual Backup (SQLite or PostgreSQL)
```bash
DATABASE_URL="file:$(pwd)/dev.db" \
BACKUP_DIR="./backups" \
BACKUP_ENCRYPTION_KEY="your-strong-passphrase" \
./scripts/backup-db.sh
```
This creates a timestamped `.gz.enc` archive alongside its `.sha256` integrity checksum and automatically prunes backups older than `BACKUP_RETENTION_DAYS` (default `14`).

### Verified Restore
```bash
DATABASE_URL="file:$(pwd)/dev.db" \
BACKUP_ENCRYPTION_KEY="your-strong-passphrase" \
./scripts/restore-db.sh ./backups/erp-sqlite-YYYYMMDDTHHMMSSZ.db.gz.enc
```
The restore script verifies the SHA-256 checksum before decrypting, saves a `.pre-restore.bak` snapshot for SQLite, and exits immediately on any error.

---

## 5. Scheduled Maintenance Cron

Schedule an hourly or daily cron job to process expired sales/repair quotes, overdue installments, batch expiry notifications, and past-due SaaS subscriptions:

```bash
0 2 * * * curl -fsS -X POST -H "Authorization: Bearer ${CRON_SECRET}" https://erp.yourdomain.dz/api/cron/maintenance
```
