# MESSURGE REST API Documentation (`/api/v1`)

Interactive Swagger UI is served locally at `/api/v1/docs` and the OpenAPI JSON spec at `/api/v1/openapi.json`.

## Authentication Headers
- Customer Endpoints: `Authorization: Bearer <USER_ACCESS_TOKEN>` (audience `messurge-user`)
- Admin Endpoints: `Authorization: Bearer <ADMIN_ACCESS_TOKEN>` (audience `messurge-admin` — strictly separate signing secret)

## Core Endpoints

| Area | Method | Path | Description |
|------|--------|------|-------------|
| Health | `GET` | `/api/v1/health` | Database connectivity & readiness |
| Auth | `POST` | `/api/v1/auth/register` | Register account + shared wallet + referral attribution |
| Auth | `POST` | `/api/v1/auth/verify-email` | Verify email + grant onboarding/referral bonuses |
| Auth | `POST` | `/api/v1/auth/login` | Authenticate user and issue rotating session tokens |
| Auth | `POST` | `/api/v1/auth/refresh` | Rotate refresh token (revokes family on reuse) |
| Auth | `POST` | `/api/v1/auth/forgot-password` | Issue password reset token |
| Auth | `POST` | `/api/v1/auth/reset-password` | Reset password & revoke all active sessions |
| Auth | `POST` | `/api/v1/auth/logout` | Revoke current session |
| Users | `GET/PATCH/DELETE` | `/api/v1/users/me` | View profile, update preferences, or delete account |
| Instagram | `GET/POST` | `/api/v1/instagram-accounts` | List or link IG profiles (max 3 default; no password) |
| Instagram | `POST` | `/api/v1/instagram-accounts/:id/verify-manual` | Confirm manual bio verification code |
| Instagram | `POST` | `/api/v1/instagram-accounts/:id/set-primary` | Switch primary Instagram profile |
| Instagram | `GET` | `/api/v1/instagram-accounts/:id/analytics` | Individual profile metrics & campaign history |
| Wallet | `GET` | `/api/v1/wallet` | Single shared wallet balance & summary |
| Wallet | `GET` | `/api/v1/wallet/transactions` | Immutable transaction ledger |
| Wallet | `GET` | `/api/v1/wallet/earnings` | Eligible reward event history |
| Discovery | `GET` | `/api/v1/discovery` | Fair-rotated feed with 0–100 MESSURGE Score |
| Discovery | `POST` | `/api/v1/discovery/sessions/start` | Start server-timed view session |
| Discovery | `POST` | `/api/v1/discovery/profiles/:id/visit` | Track `CARD_EXPAND` or `IG_LINK_OPEN` |
| Discovery | `POST` | `/api/v1/discovery/profiles/:id/save` | Save / unsave (`DELETE`) profile |
| Discovery | `POST` | `/api/v1/discovery/profiles/:id/report` | Report suspicious or policy-violating profile |
| Rewards | `POST` | `/api/v1/rewards/claim` | Claim discovery points after server-verified duration |
| Packages | `GET` | `/api/v1/packages` | Active promotion packages & subscription plans |
| Campaigns | `POST` | `/api/v1/campaigns/create-with-points` | Debit shared wallet & activate campaign immediately |
| Campaigns | `GET` | `/api/v1/campaigns` | User's own campaigns & analytics |
| Payments | `POST` | `/api/v1/payments/orders` | Create pending order (`GPAY_UPI`, `RAZORPAY`, `GOOGLE_PLAY`) |
| Payments | `POST` | `/api/v1/payments/orders/:id/submit-utr` | Submit GPay UTR for manual verification |
| Payments | `POST` | `/api/v1/payments/webhooks/:provider` | HMAC-verified & deduplicated payment webhook |
| Referrals | `GET` | `/api/v1/referrals` | User referral code, stats & sanitized history |
| Support | `GET/POST` | `/api/v1/support/tickets` | Submit and view own support tickets |
| Admin | `POST` | `/api/v1/admin/auth/login` | Admin console login (RBAC + optional MFA) |
| Admin | `GET` | `/api/v1/admin/payments` | Inspect pending/verified/rejected payments |
| Admin | `POST` | `/api/v1/admin/payments/:id/approve` | Verify GPay payment & auto-activate campaign |
| Admin | `POST` | `/api/v1/admin/payments/:id/reject` | Reject invalid payment submission |
| Admin | `POST` | `/api/v1/admin/payments/:id/refund` | Refund paid order & reverse points if applicable |
