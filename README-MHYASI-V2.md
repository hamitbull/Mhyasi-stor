# MHYASI STORE V2

A clean multi-vendor marketplace rebuild isolated from the legacy application. Existing root-level files are intentionally left untouched and are not imported or reused.

## Marketplace roles
- **Customer:** browse and search products, place orders, and track order status.
- **Vendor:** apply to open a shop, manage listings, stock and fulfilment after approval.
- **Admin:** approve vendors and listings, moderate the marketplace, and review orders and commissions.

## Architecture
- `mobile/`: Flutter Android application.
- `backend/`: Cloudflare Workers API and D1 database.
- `.github/workflows/`: Android APK build and Cloudflare deployment.

## Implemented foundation
- Flutter Android app scaffold with a demo product catalogue.
- Cloudflare Worker health endpoint and product catalogue API.
- Vendor application endpoint (`POST /api/vendors/apply`); new applications are pending approval.
- D1 schema for vendors, products, customers, orders, order items, payment attempts, manual transfer review and vendor settlements.
- Product catalogue only exposes vendor listings after vendor approval and product approval.
- Existing legacy app files remain untouched.

## Not yet production-ready
Authentication, admin approval screens, vendor dashboard, cart/checkout, order creation, delivery tracking, Paystack transaction initialization and webhook verification, manual bank-transfer reconciliation screens, commission configuration, payout automation, image uploads, rate limiting and production security still need implementation. Do not accept real customer payments until these controls are built and tested.

## Android APK
The Android workflow builds a release APK and uploads it as a GitHub Actions artifact. A workflow run being queued or in progress does not mean an APK is ready; download only after the run succeeds.

## Cloudflare setup
1. Create a D1 database named `mhyasi-store-db`.
2. Replace `REPLACE_WITH_YOUR_D1_DATABASE_ID` in `backend/wrangler.toml` with its actual database ID.
3. Add GitHub repository secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`.
4. Run the Cloudflare deployment workflow.

The payment design supports two customer choices: (1) manual bank transfer, which stays pending until an admin reconciles it, and (2) Paystack Checkout, where supported channels such as card and bank transfer can be offered. Paystack success must be verified server-side or by a signature-verified webhook before fulfilling an order. Paystack split payments/subaccounts can later route vendor shares and platform commission; each vendor's settlement setup must be verified before activation. No real payment collection is enabled in this scaffold. See [Paystack transaction docs](https://paystack.com/docs/v2/api/transaction), [verification guide](https://paystack.com/docs/payments/verify-payments/) and [multi-split guide](https://paystack.com/docs/payments/multi-split-payments/).\n\nThe app currently uses a safe demo catalogue until the live API is deployed and configured.
