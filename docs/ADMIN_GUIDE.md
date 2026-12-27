# MESSURGE Admin Operations Guide

## 1. Initial Admin Setup
Seed the initial `SUPER_ADMIN` using environment variables (never hardcoded in source):
```bash
cd backend
SEED_SUPER_ADMIN_EMAIL="you@domain.com" SEED_SUPER_ADMIN_PASSWORD="StrongPassword#2026" npm run prisma:seed
```
Change password / enable TOTP MFA immediately in production.

## 2. Verifying Pending GPay Payments (SOP)
1. Sign in as `PAYMENT_ADMIN` or `SUPER_ADMIN` in the Admin Web Console (`http://localhost:5173`).
2. Open **GPay & Payments**.
3. Locate orders in `AWAITING_VERIFICATION` and inspect the customer's submitted 12-digit UTR reference.
4. Open your real Google Pay / bank statement app and verify that the **exact INR amount** arrived with a matching UTR.
5. Enter your internal GPay record ref and click **Approve** (activates the campaign automatically) or **Reject** (cancels pending campaign & notifies customer).

## 3. Managing Packages, Reward Rules & Ranking Weights
- **Packages**: Adjust Starter (₹49 / 1d), Growth (₹99 / 3d), Popular (₹199 / 7d), Premium (₹349 / 14d), prices, durations, points cost, and maximum exposure caps.
- **Point Rules**: Configure points per discovery session, daily/weekly caps, minimum viewing seconds, and velocity thresholds.
- **Ranking Engine**: Adjust the 6 organic `MESSURGE Score` weights, promoted slot ratio, and frequency cap hours. Payments never directly raise organic quality scores.
