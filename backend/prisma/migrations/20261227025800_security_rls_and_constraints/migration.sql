-- Custom Data Integrity Constraints, Unique Partial Indexes, and PostgreSQL Row-Level Security (RLS)

-- 1. Enforce non-negative wallet balances at the database level
ALTER TABLE "wallet_accounts"
  ADD CONSTRAINT "chk_wallet_available_balance_non_negative" CHECK ("available_balance" >= 0),
  ADD CONSTRAINT "chk_wallet_pending_balance_non_negative" CHECK ("pending_balance" >= 0);

-- 2. Enforce 0-100 bounds on MESSURGE Score
ALTER TABLE "instagram_accounts"
  ADD CONSTRAINT "chk_ig_messurge_score_range" CHECK ("messurge_score" >= 0 AND "messurge_score" <= 100);

ALTER TABLE "discovery_profiles"
  ADD CONSTRAINT "chk_discovery_messurge_score_range" CHECK ("messurge_score" >= 0 AND "messurge_score" <= 100);

-- 3. Prevent duplicate linking of the same verified Instagram profile across MESSURGE accounts
CREATE UNIQUE INDEX IF NOT EXISTS "uq_instagram_verified_username"
  ON "instagram_accounts" (LOWER("username"))
  WHERE "verification_status" = 'VERIFIED' AND "deleted_at" IS NULL;

-- 4. Provision least-privilege non-superuser application role `messurge_app` when permitted
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'messurge_app') THEN
    CREATE ROLE messurge_app LOGIN PASSWORD 'messurge_local_app_pw_2026' NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT;
  END IF;
EXCEPTION
  WHEN insufficient_privilege THEN
    RAISE NOTICE 'Skipping role creation due to insufficient privileges on managed Postgres';
END
$$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'messurge_app') THEN
    GRANT USAGE ON SCHEMA public TO messurge_app;
    GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO messurge_app;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO messurge_app;
  END IF;
EXCEPTION
  WHEN insufficient_privilege THEN
    RAISE NOTICE 'Skipping role grant due to insufficient privileges';
END
$$;

-- 5. Enable Row-Level Security (RLS) on private customer-scoped tables
-- Policies restrict access for non-bypass sessions to rows matching current_setting('app.current_user_id', true).
-- Note: Backend admin/system transactions explicitly set `app.bypass_rls = 'true'` locally when authorized.

ALTER TABLE "user_profiles" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "rls_user_profiles_isolation" ON "user_profiles"
  USING (current_setting('app.bypass_rls', true) = 'true' OR "user_id" = current_setting('app.current_user_id', true))
  WITH CHECK (current_setting('app.bypass_rls', true) = 'true' OR "user_id" = current_setting('app.current_user_id', true));

ALTER TABLE "user_sessions" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "rls_user_sessions_isolation" ON "user_sessions"
  USING (current_setting('app.bypass_rls', true) = 'true' OR "user_id" = current_setting('app.current_user_id', true))
  WITH CHECK (current_setting('app.bypass_rls', true) = 'true' OR "user_id" = current_setting('app.current_user_id', true));

ALTER TABLE "instagram_accounts" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "rls_instagram_accounts_isolation" ON "instagram_accounts"
  USING (current_setting('app.bypass_rls', true) = 'true' OR "user_id" = current_setting('app.current_user_id', true))
  WITH CHECK (current_setting('app.bypass_rls', true) = 'true' OR "user_id" = current_setting('app.current_user_id', true));

ALTER TABLE "wallet_accounts" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "rls_wallet_accounts_isolation" ON "wallet_accounts"
  USING (current_setting('app.bypass_rls', true) = 'true' OR "user_id" = current_setting('app.current_user_id', true))
  WITH CHECK (current_setting('app.bypass_rls', true) = 'true' OR "user_id" = current_setting('app.current_user_id', true));

ALTER TABLE "wallet_transactions" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "rls_wallet_transactions_isolation" ON "wallet_transactions"
  USING (current_setting('app.bypass_rls', true) = 'true' OR "user_id" = current_setting('app.current_user_id', true))
  WITH CHECK (current_setting('app.bypass_rls', true) = 'true' OR "user_id" = current_setting('app.current_user_id', true));

ALTER TABLE "reward_events" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "rls_reward_events_isolation" ON "reward_events"
  USING (current_setting('app.bypass_rls', true) = 'true' OR "user_id" = current_setting('app.current_user_id', true))
  WITH CHECK (current_setting('app.bypass_rls', true) = 'true' OR "user_id" = current_setting('app.current_user_id', true));

ALTER TABLE "saved_profiles" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "rls_saved_profiles_isolation" ON "saved_profiles"
  USING (current_setting('app.bypass_rls', true) = 'true' OR "user_id" = current_setting('app.current_user_id', true))
  WITH CHECK (current_setting('app.bypass_rls', true) = 'true' OR "user_id" = current_setting('app.current_user_id', true));

ALTER TABLE "campaigns" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "rls_campaigns_isolation" ON "campaigns"
  USING (current_setting('app.bypass_rls', true) = 'true' OR "user_id" = current_setting('app.current_user_id', true))
  WITH CHECK (current_setting('app.bypass_rls', true) = 'true' OR "user_id" = current_setting('app.current_user_id', true));

ALTER TABLE "payments" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "rls_payments_isolation" ON "payments"
  USING (current_setting('app.bypass_rls', true) = 'true' OR "user_id" = current_setting('app.current_user_id', true))
  WITH CHECK (current_setting('app.bypass_rls', true) = 'true' OR "user_id" = current_setting('app.current_user_id', true));

ALTER TABLE "payment_verifications" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "rls_payment_verifications_isolation" ON "payment_verifications"
  USING (current_setting('app.bypass_rls', true) = 'true' OR "submitted_by_user_id" = current_setting('app.current_user_id', true))
  WITH CHECK (current_setting('app.bypass_rls', true) = 'true' OR "submitted_by_user_id" = current_setting('app.current_user_id', true));

ALTER TABLE "referrals" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "rls_referrals_isolation" ON "referrals"
  USING (current_setting('app.bypass_rls', true) = 'true' OR "referrer_user_id" = current_setting('app.current_user_id', true) OR "referred_user_id" = current_setting('app.current_user_id', true))
  WITH CHECK (current_setting('app.bypass_rls', true) = 'true' OR "referrer_user_id" = current_setting('app.current_user_id', true));

ALTER TABLE "subscriptions" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "rls_subscriptions_isolation" ON "subscriptions"
  USING (current_setting('app.bypass_rls', true) = 'true' OR "user_id" = current_setting('app.current_user_id', true))
  WITH CHECK (current_setting('app.bypass_rls', true) = 'true' OR "user_id" = current_setting('app.current_user_id', true));

ALTER TABLE "notifications" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "rls_notifications_isolation" ON "notifications"
  USING (current_setting('app.bypass_rls', true) = 'true' OR "user_id" = current_setting('app.current_user_id', true))
  WITH CHECK (current_setting('app.bypass_rls', true) = 'true' OR "user_id" = current_setting('app.current_user_id', true));

ALTER TABLE "device_tokens" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "rls_device_tokens_isolation" ON "device_tokens"
  USING (current_setting('app.bypass_rls', true) = 'true' OR "user_id" = current_setting('app.current_user_id', true))
  WITH CHECK (current_setting('app.bypass_rls', true) = 'true' OR "user_id" = current_setting('app.current_user_id', true));

ALTER TABLE "support_tickets" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "rls_support_tickets_isolation" ON "support_tickets"
  USING (current_setting('app.bypass_rls', true) = 'true' OR "user_id" = current_setting('app.current_user_id', true))
  WITH CHECK (current_setting('app.bypass_rls', true) = 'true' OR "user_id" = current_setting('app.current_user_id', true));
