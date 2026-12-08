# Privacy Policy — Bhakti Mala

**Effective Date:** December 8, 2026  
**Developer:** Trishul Developers  
**Package ID:** `com.trishul.bhaktimala`

Bhakti Mala is designed from the ground up as a **100% offline, zero-permission** Japa and Naam-Japa Mala counter. Your spiritual practice is personal and stays strictly on your device.

## 1. Zero Data Collection

Bhakti Mala does **not** collect, transmit, sell, rent, or share any personal data, usage analytics, crash telemetry, device identifiers, or advertising IDs.

- **No Internet Access:** The Android app declares **zero `<uses-permission>` entries** in `AndroidManifest.xml` — not even `android.permission.INTERNET`. The embedded WebView enforces `blockNetworkLoads = true`, `blockNetworkImage = true`, and serves assets exclusively from the local application bundle.
- **No Accounts or Cloud Sync:** There is no sign-in, no remote server, and no cloud backup. `android:allowBackup="false"` and strict `data_extraction_rules.xml` exclusions ensure Android does not automatically upload your sadhana logs to cloud backups.
- **No Ads or Third-Party SDKs:** Bhakti Mala contains zero third-party analytics, advertising, or tracking libraries.

## 2. Local Storage & Backups

All app data — including chant counts, completed malas, Sankalpa goals, custom mantras, audio/theme preferences, and sadhana history — is stored exclusively in local device storage (`localStorage` and local app preferences).

When you explicitly choose to **Export** or **Import** a JSON or CSV backup:
- On Android, Bhakti Mala uses Android's built-in Storage Access Framework (`ACTION_CREATE_DOCUMENT` / `ACTION_OPEN_DOCUMENT`), which grants one-time access solely to the specific file you select without requiring broad storage permissions.
- In a web browser (PWA), exports are generated locally on your device as standard file downloads.

## 3. Permissions Summary

| Platform | Permissions Requested |
| :--- | :--- |
| Android (`com.trishul.bhaktimala`) | **None (0 permissions)** |
| Web / PWA | **None** |

Haptic feedback uses Android's zero-permission `View.performHapticFeedback()` API, and screen wake/dimming controls operate strictly within the active foreground window.

## 4. Children's Privacy

Because Bhakti Mala collects no data whatsoever and cannot connect to the Internet, it is safe for users of all ages.

## 5. Contact

If you have questions about this privacy policy or want to inspect the source code, visit the public repository at [github.com/trishul-developers/bhakti-mala](https://github.com/trishul-developers/bhakti-mala) or contact `support@trishul.dev`.
