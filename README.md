# MESSURGE — Instagram Profile Discovery & Promotion Platform

MESSURGE is a production-minded Android-first platform for **legitimate Instagram profile discovery and promotion** powered by a **single shared points wallet**, an **immutable transaction ledger**, a **0–100 MESSURGE Score organic ranking engine**, **fair campaign rotation**, a **GPay/UPI manual reconciliation payment workflow**, **strict user data isolation (app-layer + PostgreSQL RLS)**, and an **RBAC-protected web Admin Console**.

> **Policy & Compliance Commitments**
> - MESSURGE is **not** a standalone social network.
> - **Never** requests Instagram passwords or uses unofficial Instagram APIs / bots.
> - **Never** automates Instagram follows, unfollows, likes, or comments.
> - **Never** requires or rewards Instagram follows; following remains strictly voluntary.
> - **Never** guarantees followers or inflates organic `MESSURGE Score` via payments.

---

## Monorepo Layout

```text
messurge/
├── android/          # Kotlin + Jetpack Compose + Material 3 + Hilt + Room + Retrofit app
├── backend/          # Node.js + TypeScript + Express + Prisma + PostgreSQL REST API v1
├── admin/            # React + TypeScript + Vite + Tailwind CSS Admin Governance Console
├── infrastructure/   # Docker Compose, Render/Cloudflare blueprints, backup scripts
├── docs/             # Architecture, Database, API, Payment, Security, Build & Deployment docs
├── .github/workflows # CI/CD pipelines (backend, admin, android, security audit, Docker)
└── .env.example      # Complete environment variable template (no real secrets)
```

---

## Quick Local Development

1. Copy `.env.example` to `.env` and fill in secrets (`openssl rand -hex 32` for JWT secrets).
2. Start PostgreSQL 16 via Docker Compose:
   ```bash
   docker compose -f infrastructure/docker-compose.yml up -d postgres
   ```
3. Run database migrations & seed initial packages, reward rules, RBAC roles, and dev admin:
   ```bash
   cd backend
   npm install
   npx prisma migrate deploy
   npm run prisma:seed
   npm run dev
   ```
4. Start the Admin Console:
   ```bash
   cd admin
   npm install
   npm run dev
   ```
5. Build & test the Android app (`android/`):
   ```bash
   cd android
   ./gradlew testDebugUnitTest assembleDebug
   ```

---

## Documentation Index

- [Architecture Overview](docs/ARCHITECTURE.md)
- [Database Schema & RLS](docs/DATABASE.md)
- [REST API v1 & OpenAPI](docs/API_DOCUMENTATION.md)
- [Payment & GPay Setup](docs/PAYMENT_SETUP.md)
- [Security & Privacy Model](docs/SECURITY.md)
- [Admin Governance Guide](docs/ADMIN_GUIDE.md)
- [Android Build & Release](docs/ANDROID_BUILD.md)
- [Deployment Guide](docs/DEPLOYMENT.md)
- [Environment Variables Reference](docs/ENVIRONMENT_VARIABLES.md)
- [Cloud Free-Tier Limits & Cost Risks](docs/FREE_TIER_LIMITS.md)
