# Original Mhyasi Store — Cloudflare backend

This Worker preserves the legacy API paths used by the original HTML app. It uses Cloudflare D1 for users, products, invoices, unlock requests and codes. Logo images are stored as D1 BLOBs in `logo_files` (2 MB limit).

## Important data safety

The repository contains a tracked `data.sqlite`, but it may not be the latest database used by the live Render service. Do not overwrite or migrate production records until a fresh backup has been exported from the actual live backend. The Worker does not create a default admin account.

## Setup

1. Create a D1 database named `mhyasi-store-legacy` in the correct Cloudflare account.
2. Put its real database ID in `wrangler.toml`.
3. Apply `schema.sql` using Wrangler.
4. Set a long random secret: `npx wrangler secret put JWT_SECRET`.
5. Optionally set `ALLOWED_ORIGINS` to the hosted app origin(s).
6. Deploy with `npx wrangler deploy`.
7. Test `/api/health`, then login, product CRUD, invoices, logo upload and admin unlock flows before changing the Android app's API URL.

## Data migration

First export a fresh copy of the production SQLite database from the current Render service. Then use the migration/export script from the repository to create D1-compatible INSERT statements. Review the export and take a second backup before importing. Password hashes can be retained; users will need to login again because the JWT signing secret changes.

This Worker is a prepared backend implementation; it is not deployed until the D1 ID and Cloudflare credentials are configured.
