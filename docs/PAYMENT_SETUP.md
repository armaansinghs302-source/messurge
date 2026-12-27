# MESSURGE Payment & GPay Setup Guide

## 1. Current Owner Setup: Manual GPay / UPI Reconciliation

Personal Google Pay (GPay) accounts **do not provide automated merchant payment-gateway webhooks**. MESSURGE is intentionally built around an honest, tamper-proof **Manual GPay Reconciliation Workflow**:

1. Customer selects a promotion package (e.g., Growth ₹99) and creates an order (`POST /api/v1/payments/orders`).
2. The backend generates an order code (`MSRG-YYYYMMDD-XXXXXX`) and returns checkout instructions (and a `upi://pay` deep link ONLY if `GPAY_ENABLED=true` and `GPAY_UPI_VPA` are configured server-side).
3. Customer pays via GPay and submits their 12-digit UTR reference (`POST /api/v1/payments/orders/:id/submit-utr`).
4. Order enters `AWAITING_VERIFICATION`; **the campaign remains `PENDING`**.
5. An authorized `PAYMENT_ADMIN` or `SUPER_ADMIN` checks incoming funds inside their real GPay / bank transaction history and clicks **Approve** in the Admin Console.
6. Approval atomically marks the order `PAID` and activates the campaign automatically.

## 2. How to Configure GPay Payment Instructions Safely

**Never hardcode UPI VPAs or bank details into the Android APK or Git.**

Configure via server environment variables in `.env` (or in the Admin Console under **GPay Settings**):
```dotenv
ACTIVE_PAYMENT_PROVIDER=GPAY_MANUAL_UPI
GPAY_ENABLED=true
GPAY_UPI_VPA=your-upi-id@bank
GPAY_PAYEE_NAME="MESSURGE Promotions"
GPAY_MERCHANT_CODE=
GPAY_INSTRUCTIONS="Pay exact order amount via Google Pay UPI, then submit your 12-digit UTR reference for admin verification."
```

## 3. Owner Privacy Disclosure (Important Before Launch)

Personal GPay / UPI transactions may display the payee's registered UPI handle and banking/account name inside customers' UPI apps and receipts. Personal GPay does **not** guarantee complete owner anonymity. For complete brand-only payee identity, upgrade to a registered merchant gateway account (e.g., Razorpay Merchant / Cashfree / PayU) with verified business KYC.

## 4. Upgrading to Automated Gateway or Google Play Billing

MESSURGE uses a `PaymentProviderAdapter` abstraction (`backend/src/services/paymentProvider.ts`):
- **Google Play Billing**: Requires Play Console Developer account, in-app product setup, and `GOOGLE_PLAY_SERVICE_ACCOUNT_JSON` for server-side `purchases.products.get` verification.
- **Razorpay Gateway**: Requires merchant KYC approval + `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, and `RAZORPAY_WEBHOOK_SECRET` for automatic HMAC-SHA256 webhook activation (`POST /api/v1/payments/webhooks/razorpay`).
