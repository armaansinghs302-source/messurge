# MESSURGE Database Architecture (PostgreSQL 16 + Prisma)

## 1. Schema Overview

Managed via Prisma ORM (`backend/prisma/schema.prisma`) with SQL migrations under `backend/prisma/migrations/`:

- **Identity & Access**: `users`, `user_profiles`, `user_sessions`, `admin_roles`, `admin_permissions`, `admin_users`, `admin_sessions`, `audit_logs`
- **Instagram & Discovery**: `instagram_accounts`, `discovery_profiles`, `discovery_sessions`, `discovery_impressions`, `profile_visits`, `saved_profiles`, `reports`, `ranking_configs`
- **Shared Wallet & Rewards**: `wallet_accounts`, `wallet_transactions`, `reward_rules`, `reward_events`, `referrals`
- **Promotions & Billing**: `campaign_packages`, `campaigns`, `campaign_events`, `payments`, `payment_verifications`, `payment_webhooks`, `subscription_plans`, `subscriptions`
- **Operations**: `notifications`, `device_tokens`, `support_tickets`, `support_messages`, `system_settings`

## 2. Database-Layer Constraints (`20261227025800_security_rls_and_constraints`)

1. **Non-Negative Wallet Invariants**:
   - `CHECK (available_balance >= 0)` and `CHECK (pending_balance >= 0)` on `wallet_accounts`.
2. **Score Bounds**:
   - `CHECK (messurge_score >= 0 AND messurge_score <= 100)` on `instagram_accounts` and `discovery_profiles`.
3. **Unique Verified Instagram Ownership**:
   - Partial unique index `uq_instagram_verified_username` on `LOWER(username) WHERE verification_status = 'VERIFIED' AND deleted_at IS NULL`.
4. **PostgreSQL Row-Level Security (RLS)**:
   - Enabled on 15 customer-scoped private tables (`wallet_accounts`, `wallet_transactions`, `payments`, `payment_verifications`, `campaigns`, `instagram_accounts`, `user_sessions`, `user_profiles`, `notifications`, `device_tokens`, `referrals`, `support_tickets`, `reward_events`, `saved_profiles`, `subscriptions`).
   - Least-privilege DB role `messurge_app` can read/write only rows matching `current_setting('app.current_user_id', true)` unless `app.bypass_rls = 'true'` is explicitly set inside an authorized server transaction.

## 3. Running Migrations & Seeds

```bash
cd backend
npx prisma migrate deploy
npm run prisma:seed
```
