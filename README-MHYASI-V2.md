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
- Flutter Android app with product search, add-to-cart, quantity controls, cart totals and a guest delivery-details checkout screen.
- `POST /api/orders` creates a pending unpaid order using server-side product prices, checks current stock, decrements inventory transactionally, and calculates vendor settlement rows using the configured 5% commission.
- Checkout does not collect money yet; the app clearly reports that payment is not enabled.
- Cloudflare Worker health endpoint and product catalogue API.
- Vendor application endpoint (`POST /api/vendors/apply`); new applications are pending approval.
- D1 schema for vendors, products, customers, orders, order items, payment attempts, manual transfer review and vendor settlements.
- Product catalogue only exposes vendor listings after vendor approval and product approval.
- Default marketplace commission: **5% (500 basis points)**.
- The commission rate is stored as a platform setting and snapshotted on each order and vendor settlement, so a future rate change will not rewrite historical orders.
- Existing legacy app files remain untouched.

## Commission example
For a ₦10,000 vendor sale, the platform commission is ₦500 and the vendor share is ₦9,500 before payment-provider fees, delivery charges, refunds or other agreed adjustments. The actual vendor settlement calculation must be performed server-side from verified order items.

## Not yet production-ready
Authentication and role permissions, admin approval screens, vendor dashboard, customer order-history API, delivery tracking, Paystack transaction initialization and webhook verification, manual bank-transfer reconciliation screens, admin commission controls, payout automation, image uploads, rate limiting and production security still need implementation. The current guest checkout endpoint is a development foundation and must not be exposed to real traffic until authentication/abuse protection and end-to-end tests are added. Do not accept real customer payments until these controls are built and tested.

## Android APK
The Android workflow builds a release APK and uploads it as a GitHub Actions artifact. The initial scaffold release build completed successfully. A newer build containing the cart and checkout UI is running here: [latest Android build](https://github.com/hamitbull/Mhyasi-stor/actions/runs/51946154957). Open its Artifacts section after it succeeds and download `mhyasi-store-release-apk`. Artifacts expire after the retention period shown by GitHub.

## Cloudflare setup
1. Create a D1 database named `mhyasi-store-db`.
2. Replace `REPLACE_WITH_YOUR_D1_DATABASE_ID` in `backend/wrangler.toml` with its actual database ID. The current deployment workflow is stopping at the D1 migration step because this placeholder has not yet been configured.
3. Add GitHub repository secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`.
4. Run the Cloudflare deployment workflow.

## Payments
The payment design supports two customer choices: (1) manual bank transfer, which stays pending until an admin reconciles it, and (2) Paystack Checkout, where supported channels such as card and bank transfer can be offered. Paystack success must be verified server-side or by a signature-verified webhook before fulfilling an order. Paystack split payments/subaccounts can later route vendor shares and platform commission; each vendor's settlement setup must be verified before activation. No real payment collection is enabled in this scaffold.

References: [Paystack transaction docs](https://paystack.com/docs/v2/api/transaction), [verification guide](https://paystack.com/docs/payments/verify-payments/) and [multi-split guide](https://paystack.com/docs/payments/multi-split-payments/).

The app currently uses a safe demo catalogue until the live API is deployed and configured.


## Legacy repository audit and Android compatibility

The original repository application is a shop-owner point-of-sale/inventory tool (products, cart, invoices, shop profile, unlock requests and admin approvals), not yet the new public multi-vendor shopping marketplace. The Android wrapper now packages the original `index.html` interface as a bundled WebView asset so its screen layout and existing browser-side flows can be tested on a phone.

Repairs made to the legacy Node API on this rebuild branch:
- Added the `/api/me`, `PUT /api/products/:id`, `/api/codes` and `/api/decline` endpoints called by the existing interface.
- Login no longer sends the stored password hash back to the app; login tokens expire after 12 hours.
- Registration now validates usernames and password length.
- Unlock codes use cryptographically secure random bytes; redemption is restricted to the intended username and checks expiry.
- Logo uploads are limited to PNG/JPEG/WebP and 2 MB.
- New database creation requires administrator credentials from environment variables instead of shipping the default `admin/admin123` login.
- A missing persistent JWT secret is replaced with a temporary random process secret and a warning; configure `JWT_SECRET` for stable production sessions.
- Added a root `.gitignore` for future dependency, upload, database and secret files. Previously committed `node_modules/` and `data.sqlite` entries are still tracked until deliberately removed; inspect the SQLite file for personal data before sharing the repository publicly.

Important limitations before production: the old Render API URL is still configured in the original interface, the repaired Node API on this branch has not yet been deployed to that service, and the WebView build has not yet been installed on a physical phone. Logo file-picker and browser print popups may need Android-specific WebView handling. The current Android artifact is for UI testing, not real sales or payment processing.
