# MESSURGE Deployment Guide (Dev / Staging / Production)

## 1. Local Development (Docker Compose)
```bash
cp .env.example .env
docker compose -f infrastructure/docker-compose.yml up -d postgres
cd backend && npm ci && npx prisma migrate deploy && npm run prisma:seed && npm run dev
cd admin && npm ci && npm run dev
```

## 2. Full Containerized Stack
```bash
docker compose -f infrastructure/docker-compose.yml --profile full up --build
```

## 3. Free-Tier Staging / Portable Deployment
1. **Database (Supabase Free PostgreSQL)**:
   - Provision a Supabase project (free tier, no credit card).
   - Run `DATABASE_URL="<supabase_direct_url>" npx prisma migrate deploy` and `npm run prisma:seed`.
2. **Backend API (Render Free Web Service / Docker)**:
   - Use `infrastructure/deployment/render.yaml` pointing to `./backend/Dockerfile`.
   - Set all secrets in the Render dashboard (`JWT_*`, `ADMIN_JWT_*`, `DATABASE_URL`, `ADMIN_CORS_ORIGIN`).
3. **Admin Console (Cloudflare Pages)**:
   - Root directory: `admin`, Build command: `npm ci && npm run build`, Output directory: `dist`.
   - Environment variable: `VITE_API_BASE_URL=https://<your-backend-url>/api/v1`.
4. **Automated Backups**:
   - Schedule `infrastructure/scripts/backup-postgres.sh` via cron or GitHub Actions to encrypted S3/R2 storage before handling production payments.
