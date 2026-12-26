# MHYASI STORE V2

A clean rebuild isolated from the legacy application. Existing root-level files are intentionally left untouched and are not imported or reused.

## Architecture
- `mobile/`: Flutter Android application.
- `backend/`: Cloudflare Workers API and D1 migration.
- `.github/workflows/`: Android APK build and optional Cloudflare deployment.

## Android APK
The workflow generates the Android platform wrapper with Flutter, builds a release APK, and uploads it as a GitHub Actions artifact.

## Cloudflare setup
1. Create a D1 database named `mhyasi-store-db`.
2. Put its database ID into `backend/wrangler.toml`.
3. Add GitHub repository secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`.
4. Run the Cloudflare deployment workflow.

The app currently uses a safe demo catalogue until a live API URL and production catalogue are configured.
