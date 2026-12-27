# Cloud Infrastructure & Free-Tier Limits Audit (Checked December 2026)

MESSURGE uses a portable Docker + PostgreSQL + static React + Android architecture so you can start on zero-cost tiers without vendor lock-in and without activating paid services prematurely.

| Layer | Candidate Free Service | Verified Free-Tier Limits (2026) | Credit Card Required? | Key Restrictions & Potential Future Charges |
|-------|------------------------|------------------------------------|-----------------------|-----------------------------------------------|
| **PostgreSQL Database** | **Supabase Free Plan** | 500 MB database size, 5 GB outbound egress, 1 GB file storage, 50,000 MAU | No | **Auto-pauses after 7 days of inactivity.** Pro tier starts at **$25/month** when exceeding 500 MB DB or needing zero auto-pause. |
| **Admin Web Panel** | **Cloudflare Pages** | Unlimited static bandwidth & requests, 500 builds/month, 20,000 files/site (25 MiB max/file) | No | Dynamic Pages Functions share Workers Free quota (100,000 req/day). Pro / Workers Paid starts at **$5/month** if server functions scale beyond free cap. |
| **Backend API Container** | **Render Free Web Service** (or local Docker Compose) | 750 free instance hours/month, 512 MB RAM, 0.1 CPU | No | **Spins down after 15 min without traffic** (cold start ~30–60s). Note: Render's free Postgres expires after 30 days, so prefer Supabase Free Postgres or self-hosted Docker Compose. Paid Starter compute starts at ~$7/month. |
| **Push Notifications** | **Firebase Cloud Messaging (Spark Plan)** | Unlimited FCM push notifications | No | Free on Spark plan. External Blaze billing only applies if opting into paid GCP/Firebase products outside FCM. |
| **CI/CD** | **GitHub Actions** | Unlimited on public repos; 2,000 min/month on private repos | No | Overages on private repos billed per minute beyond 2,000 min/mo. |
| **Local Development** | **Docker Compose** | PostgreSQL 16 + Backend + Admin locally | No | Zero external cost; runs offline/locally. |

## Mandatory Pre-Launch Approval Checklist
- Do **not** purchase custom domains or activate paid compute/database tiers without explicit owner approval.
- Use temporary provider URLs (`*.onrender.com`, `*.pages.dev`, `localhost`) during development and staging.
- Automated backups (`infrastructure/scripts/backup-postgres.sh`) should run via cron/object storage before moving to production traffic.
