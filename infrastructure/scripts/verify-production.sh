#!/usr/bin/env bash
set -euo pipefail

# End-to-End Live Production Verification Script for MESSURGE
# Usage:
#   BACKEND_URL="https://api.yourdomain.com" \
#   ADMIN_EMAIL="admin@yourdomain.com" \
#   ADMIN_PASSWORD="YourAdminPassword" \
#   ./infrastructure/scripts/verify-production.sh

if [[ -z "${BACKEND_URL:-}" ]]; then
  echo "Error: BACKEND_URL is required (e.g. https://messurge-api.onrender.com)" >&2
  exit 1
fi

BASE="${BACKEND_URL%/}"
API="${BASE}/api/v1"
RAND="$(date +%s)_$$"
TEST_EMAIL="prod_smoke_${RAND}@verify.messurge.local"
TEST_USER="smoke_${RAND}"
TEST_PASS="SmokeVerify#2026!"

echo "1. Checking /api/v1/health on ${API}..."
HEALTH=$(curl -sf "${API}/health")
echo "$HEALTH" | grep -q '"status":"healthy"' || { echo "Health check failed: $HEALTH" >&2; exit 1; }
echo "$HEALTH" | grep -q '"database":"connected"' || { echo "Database check failed: $HEALTH" >&2; exit 1; }
echo "   OK: Health & DB connected."

echo "2. Registering temporary verification user..."
REG_JSON=$(curl -sf -X POST "${API}/auth/register" \
  -H "Content-Type: application/json" \
  -d "{\"email\":\"${TEST_EMAIL}\",\"username\":\"${TEST_USER}\",\"password\":\"${TEST_PASS}\",\"displayName\":\"Prod Smoke Test\"}")

ACCESS_TOKEN=$(node -e "const d=JSON.parse(process.argv[1]); if(!d.success||!d.data.tokens.accessToken) process.exit(1); console.log(d.data.tokens.accessToken);" "$REG_JSON")
echo "   OK: Auth registration succeeded."

echo "3. Verifying /users/me and /wallet..."
ME_JSON=$(curl -sf "${API}/users/me" -H "Authorization: Bearer ${ACCESS_TOKEN}")
echo "$ME_JSON" | grep -q "${TEST_EMAIL}" || { echo "/users/me mismatch" >&2; exit 1; }

WALLET_JSON=$(curl -sf "${API}/wallet" -H "Authorization: Bearer ${ACCESS_TOKEN}")
echo "$WALLET_JSON" | grep -q '"sharedAcrossAccounts":true' || { echo "/wallet check failed" >&2; exit 1; }
echo "   OK: User profile & shared wallet verified."

echo "4. Verifying discovery recommendations & promotion packages..."
DISC_JSON=$(curl -sf "${API}/discovery?limit=5" -H "Authorization: Bearer ${ACCESS_TOKEN}")
echo "$DISC_JSON" | grep -q '"items"' || { echo "/discovery failed" >&2; exit 1; }

PKG_JSON=$(curl -sf "${API}/packages")
PKG_ID=$(node -e "const d=JSON.parse(process.argv[1]); if(!d.data?.length) process.exit(1); console.log(d.data[0].id);" "$PKG_JSON")
echo "   OK: Discovery & packages verified (first package ID: ${PKG_ID})."

echo "5. Verifying campaigns & payments endpoints..."
CAMP_LIST=$(curl -sf "${API}/campaigns" -H "Authorization: Bearer ${ACCESS_TOKEN}")
echo "$CAMP_LIST" | grep -q '"success":true' || { echo "/campaigns failed" >&2; exit 1; }

ORD_JSON=$(curl -sf -X POST "${API}/payments/orders" \
  -H "Authorization: Bearer ${ACCESS_TOKEN}" \
  -H "Content-Type: application/json" \
  -d "{\"purpose\":\"POINTS_PACK\",\"paymentMethod\":\"GPAY_UPI\",\"pointsPackSlug\":\"points-250\",\"idempotencyKey\":\"smoke_ord_${RAND}\"}")
echo "$ORD_JSON" | grep -q '"orderCode"' || { echo "/payments/orders failed" >&2; exit 1; }
echo "   OK: Campaigns & GPay order creation verified."

if [[ -n "${ADMIN_EMAIL:-}" && -n "${ADMIN_PASSWORD:-}" ]]; then
  echo "6. Verifying admin authentication & dashboard KPIs..."
  ADM_LOGIN=$(curl -sf -X POST "${API}/admin/auth/login" \
    -H "Content-Type: application/json" \
    -d "{\"email\":\"${ADMIN_EMAIL}\",\"password\":\"${ADMIN_PASSWORD}\"}")
  ADM_TOKEN=$(node -e "const d=JSON.parse(process.argv[1]); if(!d.success||!d.data.tokens.accessToken) process.exit(1); console.log(d.data.tokens.accessToken);" "$ADM_LOGIN")
  ADM_DASH=$(curl -sf "${API}/admin/dashboard" -H "Authorization: Bearer ${ADM_TOKEN}")
  echo "$ADM_DASH" | grep -q '"totalUsers"' || { echo "/admin/dashboard failed" >&2; exit 1; }
  echo "   OK: Admin API verified."
else
  echo "6. Skipping admin verification (ADMIN_EMAIL / ADMIN_PASSWORD not provided)."
fi

echo "7. Cleaning up temporary verification user via DELETE /users/me..."
curl -sf -X DELETE "${API}/users/me" \
  -H "Authorization: Bearer ${ACCESS_TOKEN}" \
  -H "Content-Type: application/json" \
  -d "{\"password\":\"${TEST_PASS}\",\"confirmation\":\"DELETE_MY_ACCOUNT\"}" > /dev/null
echo "   OK: Cleanup complete."

echo "ALL PRODUCTION API CHECKS PASSED."
