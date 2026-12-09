# Bhakti Mala

**Zero-permission, 100% offline 108-bead Japa & Naam-Japa Mala counter for Android and PWA.**

Built by **Trishul Developers** (`com.trishul.bhaktimala`) with a pure Kotlin native Android WebView shell, zero runtime npm dependencies, zero AndroidX/Capacitor bloat, and zero Android permissions.

## Highlights

- **100% Offline & Zero Permissions:** Declares **0 `<uses-permission>` entries** in `AndroidManifest.xml` (no `INTERNET`, no `VIBRATE`, no storage permissions). Verified automatically in CI on every PR and release.
- **Tactile 108-Bead Mala Canvas:** Sacred bead styles (Rudraksha, Tulsi, Sphatik, Sandalwood) with Sumeru bead crown and smooth bead-advancement physics.
- **Eyes-Closed Sadhana Support:**
  - **Hardware Volume-Key Counting** (`dispatchKeyEvent` intercepts both `ACTION_DOWN` and `ACTION_UP` with 140ms debounce, suppressing the Android volume HUD).
  - **Dhyana Veil** low-brightness dimming (`screenBrightness = 0.01f`, auto-restored on exit and `onPause()`).
  - **Keep Screen On** (`FLAG_KEEP_SCREEN_ON`, auto-cleared on `onPause()`).
  - **Zero-Permission Native Haptics** via `View.performHapticFeedback()` (`bead`, `quarter`, `mala_complete`, `undo`, `light`).
- **Offline Synthesized Audio:** Web Audio wooden bead clicks, temple bell resonance on mala completion, and optional tanpura drone — zero external audio files or CDNs.
- **Sadhana Analytics & Sankalpa:** Daily Sankalpa progress, streak tracking (with optional grace day), Muhurta timing breakdown, Purashcharana ETA, custom mantras, and local JSON/CSV export & import via Android Storage Access Framework (SAF).
- **Android 12+ Splash Screen & Material You:** Edge-to-edge system bar theming, predictive back (`OnBackInvokedCallback`), and adaptive + monochrome launcher icons.

## Repository Architecture

```text
bhakti-mala/
├── android/                     # Pure Kotlin Activity + hardened offline WebView shell (AGP 8.13.2, Gradle 8.13, SDK 36)
│   └── app/src/main/
│       ├── AndroidManifest.xml  # 0 permissions, allowBackup=false, usesCleartextTraffic=false
│       ├── java/com/trishul/bhaktimala/MainActivity.kt
│       └── res/                 # Adaptive/monochrome vectors, Android 12+ splash themes, data_extraction_rules.xml
├── www/                         # Modular zero-dependency web app & PWA (synced into Android assets at build time)
├── scripts/
│   ├── generate-icons.mjs       # Pure Node (node:zlib) 4x supersampled PNG icon generator
│   ├── set-version.mjs          # Atomic SemVer bumper across package.json & www/sw.js
│   ├── verify-offline.mjs       # Static audit: 0 external URLs, 0 permissions, 0 hardcoded dates
│   └── sync-phonepe-metadata.mjs# PhonePe Indus Appstore metadata validator & sync script
├── store-assets/
│   └── phonepe-metadata.json    # 12-language (English + 11 Indian languages) store metadata
├── tests/
│   └── state-analytics.test.mjs # Node built-in test runner suite
└── docs/ci-workflows/
    ├── verify.yml               # PR & main CI template: offline audit, unit tests, debug APK
    └── release.yml              # Tag v* release template: signed APK & PhonePe metadata
```

## Development & Build Commands

Requires **Node.js 18+** (CI uses Node 22) and **JDK 17 + Android SDK 36** for Android builds.

```bash
# Run offline, zero-permission, and hardcoded-date static audit
npm run verify-offline

# Run unit tests (zero npm dependencies)
npm test

# Generate 4x supersampled PNG icons for PWA, store, and Android mipmaps
npm run generate-icons

# Validate PhonePe Appstore metadata (12 languages)
node scripts/sync-phonepe-metadata.mjs --validate-only

# Bump SemVer across package.json and www/sw.js
npm run set-version -- 1.0.1

# Install CI workflow templates into .github/workflows/
mkdir -p .github/workflows && cp docs/ci-workflows/*.yml .github/workflows/

# Build Android Debug APK (auto-generates launcher PNGs if missing)
cd android && gradle assembleDebug
```

## Release Signing

Release builds read signing credentials from environment variables (falling back cleanly to unsigned/debug when unset):

- `ANDROID_KEYSTORE_PATH`
- `ANDROID_KEYSTORE_PASSWORD`
- `ANDROID_KEY_ALIAS`
- `ANDROID_KEY_PASSWORD`

Tagging `vX.Y.Z` (matching `package.json`) triggers `.github/workflows/release.yml`, which verifies `zipalign`, `apksigner`, `jarsigner`, and zero permissions on both APK and AAB before publishing a GitHub Release with `SHA256SUMS.txt`.

## Privacy & License

See [PRIVACY.md](PRIVACY.md) for our zero-data-collection guarantee. Licensed under the MIT License.
