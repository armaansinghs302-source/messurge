# MESSURGE System Architecture

## 1. High-Level Topology

```text
[ Android App (Kotlin / Compose) ] ──HTTPS REST──▶ [ Express API v1 (TypeScript) ] ──Prisma + RLS──▶ [ PostgreSQL 16 ]
[ Admin Console (React / Vite)   ] ──Admin JWT──▶ [ /api/v1/admin/* (RBAC)      ] ──Audit Logs──▶ [ PostgreSQL 16 ]
                                                        │
                                                        ├─▶ Campaign Lifecycle Scheduler (30s interval)
                                                        ├─▶ PaymentProvider Adapter (GPay Manual / Razorpay / Play Billing)
                                                        └─▶ FCM Push Dispatcher (Optional Firebase Admin SDK)
```

## 2. Core Architectural Guarantees

### Single Shared Points Wallet
- Each MESSURGE `User` owns **one** `WalletAccount` (`user_id` unique).
- A user can link up to **3 Instagram profiles** initially (`max_linked_instagram_accounts`), switch primary profile, and attribute earnings/spending to specific `instagram_account_id` rows inside `wallet_transactions`—while all credits and debits hit the single shared `WalletAccount`.
- Every mutation acquires an explicit PostgreSQL row lock (`SELECT ... FOR UPDATE`) inside a `Serializable` transaction and enforces `idempotency_key` uniqueness.

### Separation of Organic Ranking & Paid Delivery
- **Organic `MESSURGE Score` (0–100)**: computed by `rankingService.ts` from `profileCompleteness`, `genuineVisits`, `viewerRelevance`, `recentActivity`, `qualityCompliance`, and `campaignEligibility`.
- **Paid Campaigns**: never alter or inflate `messurge_score`. Instead, active campaigns enter a fair-rotation promoted pool (`promotedSlotRatio`, priority weight, remaining budget ratio, and starvation-prevention timer) interleaved with organic recommendations.
- **Metrics Separation**: `discovery_impressions`, `profile_visits` (`CARD_EXPAND` vs `IG_LINK_OPEN`), and `followers_verified` (only via official Meta Graph API) are stored and displayed separately. Unverified follower counts always render as `"Not verified"`.

### Safe GPay Payment Architecture
- Opening a UPI deep link (`upi://pay`) is never treated as proof of payment.
- Customers submit their UTR reference -> payment enters `AWAITING_VERIFICATION` while the campaign remains `PENDING`.
- Only an authorized `PAYMENT_ADMIN` or `SUPER_ADMIN` verifying actual bank/GPay records can approve the order, which atomically flips `Payment -> PAID` and activates the campaign via `fulfillVerifiedPaymentInTx`.
