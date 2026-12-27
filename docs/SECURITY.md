# MESSURGE Security, Privacy & Anti-Fraud Model

## 1. Strict Customer Data Isolation
- Every private query derives `userId` strictly from the verified JWT session (`req.authUser.userId`)—never from request bodies or query strings.
- Cross-user attempts against profiles, wallets, transactions, payments, IG account management, campaigns, or support tickets return HTTP `401`/`403`/`404` without data disclosure.
- **PostgreSQL Row-Level Security (RLS)** enforces row ownership at the database engine layer for `messurge_app` connections.

## 2. Authentication & Session Security
- Passwords hashed with **Argon2id** (`memoryCost: 65536`, `timeCost: 3`).
- Separate JWT secrets and token audiences (`messurge-user` vs `messurge-admin`) prevent customer tokens from ever invoking admin routes.
- **Refresh Token Rotation + Reuse Detection**: Reusing an old rotated refresh token revokes the entire token family immediately and raises a `SECURITY_ALERT` notification.
- **Android Storage**: Access/refresh tokens stored in `EncryptedSharedPreferences` (`AES256-GCM`).

## 3. Role-Based Access Control (Admin Console)
- `SUPER_ADMIN`: Full platform, settings, and audit log governance.
- `PAYMENT_ADMIN`: GPay verification, order approval/rejection, authorized refunds.
- `CAMPAIGN_ADMIN`: Packages, reward rules, ranking config, campaign moderation, IG profile verification.
- `SUPPORT_ADMIN`: Support tickets and operational review.
- Every admin action is written to immutable `audit_logs`. Optional TOTP MFA (`otplib`) supported via `/api/v1/admin/auth/mfa/setup`.

## 4. Anti-Fraud Controls
- **Shared Wallet**: `Serializable` transactions + `SELECT ... FOR UPDATE` row locks + unique `idempotency_key` + `CHECK (available_balance >= 0)`.
- **Discovery Rewards**: Server-timed sessions (`startedAt` validation), per-target 24h cooldown, daily/weekly caps, and hourly velocity flagging. Never rewards Instagram follows.
- **Referrals**: Blocks self-referrals, flags duplicate device/IP bursts (`FLAGGED`), holds reward until email verification, supports admin reversal.
- **Payments**: Unique `upi_transaction_ref` prevents UTR reuse; CAS status update (`PENDING | AWAITING_VERIFICATION -> PAID`) prevents double approval; HMAC-SHA256 + `externalEventId` prevents webhook forgery/replay.
