# MESSURGE Android Build & Play Store Release Guide

## 1. Tech Stack
- Kotlin 2.0.21, Jetpack Compose (BOM 2024.10.01), Material 3
- Hilt DI, Navigation Compose, Retrofit + OkHttp, Room offline cache
- `EncryptedSharedPreferences` (`security-crypto`), Firebase Cloud Messaging (`firebase-messaging`)

## 2. Building Locally
```bash
cd android
# Run JVM unit tests
./gradlew testDebugUnitTest

# Build debug APK
./gradlew assembleDebug
# Output: android/app/build/outputs/apk/debug/app-debug.apk
```

## 3. Signed Release APK & Play Store AAB
Release signing reads `android/keystore.properties` (gitignored!):
```properties
storeFile=your-upload-keystore.jks
storePassword=YOUR_STORE_PASSWORD
keyAlias=your_alias
keyPassword=YOUR_KEY_PASSWORD
```
Generate a production upload keystore with `keytool`, then build:
```bash
./gradlew assembleRelease bundleRelease
```
- **Signed Release APK**: `android/app/build/outputs/apk/release/app-release.apk`
- **Play Store App Bundle (AAB)**: `android/app/build/outputs/bundle/release/app-release.aab`

## 4. Production Checklist Before Play Store Submission
1. Update `release` `API_BASE_URL` in `android/app/build.gradle.kts` to your HTTPS production domain.
2. Add `android/app/google-services.json` from Firebase Console and enable the `com.google.gms.google-services` plugin if using FCM push notifications.
3. Replace any local verification keystore with your permanent Play App Signing upload keystore.
4. Ensure Play Console Data Safety disclosures accurately state account email, optional profile info, and zero Instagram password collection.
