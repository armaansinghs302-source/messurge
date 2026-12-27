# MESSURGE Environment Variables Reference

All variables are listed in `.env.example`. Never commit `.env` or production secrets to Git.

| Variable | Required | Scope | Purpose |
|----------|----------|-------|---------|
| `NODE_ENV` | Yes | Backend | `development`, `test`, `staging`, or `production` |
| `PORT` | Yes | Backend | HTTP listen port (default `4000`) |
| `DATABASE_URL` | Yes | Backend | PostgreSQL connection URL (owner/migration role) |
| `APP_DATABASE_URL` | Optional | Backend/Test | Non-superuser `messurge_app` role URL for RLS verification |
| `JWT_ACCESS_SECRET` | Yes | Backend | Min 32-char secret for customer access tokens |
| `JWT_REFRESH_SECRET` | Yes | Backend | Min 32-char secret for customer refresh tokens |
| `ADMIN_JWT_ACCESS_SECRET` | Yes | Backend | Isolated secret for admin panel access tokens |
| `ADMIN_JWT_REFRESH_SECRET` | Yes | Backend | Isolated secret for admin panel refresh tokens |
| `SEED_SUPER_ADMIN_EMAIL` | Seed | Backend | Bootstrap Super Admin email for `prisma:seed` |
| `SEED_SUPER_ADMIN_PASSWORD` | Seed | Backend | Bootstrap Super Admin password for `prisma:seed` |
| `GPAY_ENABLED` | Optional | Backend | `true` to emit server-configured UPI deep links |
| `GPAY_UPI_VPA` | Optional | Backend | Owner UPI VPA (server-only, never in Android APK) |
| `GPAY_PAYEE_NAME` | Optional | Backend | Payee display label shown in checkout instructions |
| `RAZORPAY_KEY_ID` / `SECRET` / `WEBHOOK_SECRET` | Optional | Backend | Merchant gateway credentials (only when approved) |
| `GOOGLE_PLAY_SERVICE_ACCOUNT_JSON` | Optional | Backend | Play Console service account JSON for Play Billing verification |
| `META_APP_ID` / `META_APP_SECRET` | Optional | Backend | Official Meta Graph API credentials for verified follower sync |
| `FIREBASE_SERVICE_ACCOUNT_JSON` | Optional | Backend | Firebase Admin SDK credentials for FCM push delivery |
| `VITE_API_BASE_URL` | Yes | Admin | API v1 URL consumed by the React Admin Console |
