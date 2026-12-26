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
- D1 schema for vendors, products, customers, orders and order items.
- Product catalogue only exposes vendor listings after vendor approval and product approval.
- Existing legacy app files remain untouched.

## Not yet production-ready
Authentication, admin approval screens, vendor dashboard, cart/checkout, order creation, delivery tracking, payment integration, commission settlement, image uploads, rate limiting and production security still need implementation. Do not accept real customer payments until these controls are built and tested.

## Android APK
The Android workflow builds a release APK and uploads it as a GitHub Actions artifact. A workflow run being queued or in progress does not mean an APK is ready; download only after the run succeeds.

## Cloudflare setup
1. Create a D1 database named `mhyasi-store-db`.
2. Replace `REPLACE_WITH_YOUR_D1_DATABASE_ID` in `backend/wrangler.toml` with its actual database ID.
3. Add GitHub repository secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`.
4. Run the Cloudflare deployment workflow.

The app currently uses a safe demo catalogue until the live API is deployed and configured.
