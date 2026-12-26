# Mhyasi Store Android app

This Android wrapper packages the original legacy Mhyasi Store interface from `index.html` in a WebView. It is intentionally kept separate from the V2 marketplace work.

The app currently uses the legacy API URL configured in the bundled HTML. Once the legacy Cloudflare backend is deployed and verified, update `MHYASI_API_BASE` in the HTML to the deployed Worker URL and rebuild the APK.

Build locally:
```sh
cd mobile
flutter pub get
flutter build apk --release
```

The first APK build is for UI/device testing. Logo file selection and invoice printing need native WebView integration testing on Android before claiming those device features are fully supported.

Build validation runs Flutter analysis against `lib/` only; Flutter's generated template test is not part of this original app.
