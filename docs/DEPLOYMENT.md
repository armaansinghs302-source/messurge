# MESSURGE Production Deployment Guide

This guide covers end-to-end hosting for **PostgreSQL**, the **Node.js/TypeScript Backend API**, the **React Admin Console**, and the **Production Android Release APK/AAB** without committing secrets or hardcoding credentials.

---

## 1. Security & Secret Rules (Mandatory)
- **Never commit** `.env`, `keystore.properties`, `*.jks`, `google-services.json`, or `DATABASE_URL` credentials to Git.
- Generate **4 distinct 64-character hex secrets** for `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `ADMIN_JWT_ACCESS_SECRET`, and `ADMIN_JWT_REFRESH_SECRET`:
  ```bash
  openssl rand -hex 32   # run 4 separate times
  ```
- Set `NODE_ENV=production` and `SEED_DEMO_PROFILES=false` in production so sample development profiles are never seeded.
- Store GPay UPI VPA (`GPAY_UPI_VPA`) only in backend environment variables or Admin Console **GPay Settings**—never inside the Android APK.

---

## 2. Step 1 — Provision Production PostgreSQL (Supabase Free or Neon/Cloud SQL)

### Option A: Supabase Free Tier (No credit card required)
1. Create a project in [Supabase](https://supabase.com) (note: free projects pause after 7 days of inactivity; upgrade to Pro before continuous production load).
2. Copy the **Direct Connection String** (port `5432`, with `?sslmode=require`) for Prisma migrations, e.g.:
   ```text
   postgresql://postgres.<ref>:<URL_ENCODED_PASSWORD>@db.<ref>.supabase.co:5432/postgres?sslmode=require
   ```
   *(If using Supabase's Supavisor transaction pooler on port `6543` for app runtime, append `&pgbouncer=true` to `DATABASE_URL` and use port `5432` when running `prisma migrate deploy`.)*

### Run Database Migrations & Initial Seed (From Local Machine or CI)
```bash
cd backend
npm ci
export DATABASE_URL="postgresql://postgres.<ref>:<PASSWORD>@db.<ref>.supabase.co:5432/postgres?sslmode=require"
export SEED_SUPER_ADMIN_EMAIL="owner@yourdomain.com"
export SEED_SUPER_ADMIN_PASSWORD="YourStrongAdminPassword#2026"
export SEED_SUPER_ADMIN_NAME="MESSURGE Super Admin"
export SEED_DEMO_PROFILES="false"

npx prisma migrate deploy
npm run prisma:seed
```
> **Note on PostgreSQL RLS migration**: On managed Postgres where superuser role creation is restricted, migration `20261227025800_security_rls_and_constraints` gracefully catches `insufficient_privilege` for `messurge_app` role creation while still applying all `CHECK` constraints, partial unique indexes, and Row-Level Security policies.

---

## 3. Step 2 — Deploy the Backend API (`backend/Dockerfile`)

### Option A: Render Web Service (Free Tier or Paid Always-On)
1. Connect `armaansinghs302-source/messurge` in [Render](https://render.com) using `infrastructure/deployment/render.yaml` (or create a **Docker Web Service** with Root Directory `./backend`).
2. Configure **Health Check Path**: `/api/v1/health` (or `/health`).
3. Set all required environment variables in the Render Dashboard (never in Git):
   - `NODE_ENV=production`
   - `PORT=4000`
   - `DATABASE_URL=<production postgres URI with sslmode=require>`
   - `APP_BASE_URL=https://<your-backend>.onrender.com`
   - `PUBLIC_SHARE_BASE_URL=https://<your-backend>.onrender.com`
   - `ADMIN_CORS_ORIGIN=https://<your-admin>.pages.dev`
   - `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `ADMIN_JWT_ACCESS_SECRET`, `ADMIN_JWT_REFRESH_SECRET` (4 distinct secrets)
   - `ACTIVE_PAYMENT_PROVIDER=GPAY_MANUAL_UPI`
   - `GPAY_ENABLED=false` (set `true` + `GPAY_UPI_VPA` when ready to accept manual GPay orders)
4. Wait for deployment and verify health:
   ```bash
   curl -s https://<your-backend>.onrender.com/api/v1/health
   ```
   Expected JSON: `"status":"healthy","database":"connected"`.

### Option B: Google Cloud Run (Portable Container)
```bash
gcloud run deploy messurge-backend \
  --source ./backend \
  --region us-east1 \
  --allow-unauthenticated \
  --port 4000 \
  --set-env-vars "NODE_ENV=production,ACTIVE_PAYMENT_PROVIDER=GPAY_MANUAL_UPI" \
  --set-secrets "DATABASE_URL=messurge-db-url:latest,JWT_ACCESS_SECRET=messurge-jwt-acc:latest,JWT_REFRESH_SECRET=messurge-jwt-ref:latest,ADMIN_JWT_ACCESS_SECRET=messurge-adm-acc:latest,ADMIN_JWT_REFRESH_SECRET=messurge-adm-ref:latest"
```
*(Starter Tier projects do not include managed PostgreSQL or Secret Manager; provide an external PostgreSQL `DATABASE_URL` or upgrade billing before attaching Cloud SQL / Secret Manager.)*

---

## 4. Step 3 — Deploy the Admin Web Console (`admin/`)

1. In **Cloudflare Pages** (Free tier, unlimited static bandwidth), connect `armaansinghs302-source/messurge`:
   - **Root directory**: `admin`
   - **Build command**: `npm ci && npm run build`
   - **Output directory**: `dist`
   - **Environment variable**: `VITE_API_BASE_URL=https://<your-backend>/api/v1`
2. Ensure `ADMIN_CORS_ORIGIN` on the backend matches your exact Cloudflare Pages URL (e.g., `https://messurge-admin.pages.dev`).
3. Sign in with `SEED_SUPER_ADMIN_EMAIL` / `SEED_SUPER_ADMIN_PASSWORD` and enable **TOTP MFA** immediately.

---

## 5. Step 4 — Build & Verify the Production Release APK / AAB

Once the public HTTPS backend URL is live, bake it into the release build via `-PRELEASE_API_BASE_URL` (or `MESSURGE_PROD_API_URL` env var) and sign with your upload keystore (`android/keystore.properties`):

```bash
cd android
./gradlew testDebugUnitTest \
  assembleRelease \
  bundleRelease \
  -PRELEASE_API_BASE_URL="https://<your-backend>/api/v1/"
```
Verify the release APK signature:
```bash
$ANDROID_HOME/build-tools/35.0.0/apksigner verify --verbose \
  app/build/outputs/apk/release/app-release.apk
```
> **Note**: In release builds, `ServerUrlValidator` and `network_security_config.xml` enforce **HTTPS-only** connections. Users can still inspect connection health (`GET /api/v1/health`) or switch staging/production HTTPS endpoints on the Login screen (`Configure` -> `Save & Test`) or in **Settings**.

---

## 6. Step 5 — Verify Live Production APIs End-to-End

Run the automated production smoke script against your live deployed HTTPS URL:
```bash
chmod +x infrastructure/scripts/verify-production.sh
BACKEND_URL="https://<your-backend>" \
ADMIN_EMAIL="owner@yourdomain.com" \
ADMIN_PASSWORD="YourStrongAdminPassword#2026" \
./infrastructure/scripts/verify-production.sh
```
This verifies:
1. `/api/v1/health` (`database: connected`)
2. Registration, login, and `/api/v1/users/me`
3. Shared wallet `/api/v1/wallet`
4. Discovery ranking `/api/v1/discovery`
5. Packages `/api/v1/packages` & GPay pending order creation `/api/v1/payments/orders`
6. Admin login `/api/v1/admin/auth/login` & dashboard KPIs `/api/v1/admin/dashboard`

---

## 7. Step 6 — Automated Backups & Monitoring
- Schedule `infrastructure/scripts/backup-postgres.sh` daily against `DATABASE_URL` and upload encrypted `.sql.gz` snapshots to private cloud storage (R2/S3/GCS).
- Monitor `/api/v1/health` every 5 minutes using an uptime monitor (e.g., Better Stack / UptimeRobot free tier).

---

## 8. Manual Steps Requiring Owner Accounts / Approval
1. Create/approve PostgreSQL hosting (Supabase/Neon/Cloud SQL) and provide `DATABASE_URL`.
2. Deploy backend container to Render/Cloud Run/Railway and set production secrets.
3. Deploy `admin/` to Cloudflare Pages and set `ADMIN_CORS_ORIGIN`.
4. Create permanent Android Play App Signing upload keystore (`android/keystore.properties`) and Firebase `google-services.json`.
5. Configure your real GPay UPI VPA inside Admin Console **GPay Settings** (or server env vars) once ready to accept manual orders.
