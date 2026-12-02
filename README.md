# FamilyGuard — Commercial Parental Safety & Device Management Platform

FamilyGuard is a production-oriented, commercial parental safety and device management platform comparable in product scope to AirDroid Parental Control, built with privacy-first principles, transparent child-facing disclosures, and strict Google Play compliance.

---

## Architecture Overview

```
c:\Users\Admin\Desktop\parent_control/
├── backend/
│   ├── src/
│   │   ├── config.ts               # Environment configuration & JWT secrets
│   │   ├── crypto.ts               # Scrypt password hashing & AES-256-GCM encryption
│   │   ├── database.ts             # Native SQLite migrations & multi-tenant schema
│   │   ├── types.ts                # TypeScript domain models & command states
│   │   ├── apiRouter.ts            # REST API routing with RBAC & tenant isolation
│   │   ├── websocket.ts            # RFC 6455 native WebSocket hub & command dispatch
│   │   ├── server.ts               # HTTP & WebSocket server bootstrapper
│   │   └── services/
│   │       ├── authService.ts          # Registration, login, JWT & refresh token rotation
│   │       ├── familyService.ts        # Family creation, child profiles, pairing sessions
│   │       ├── deviceService.ts        # Pairing redemption, heartbeat, telemetry
│   │       ├── policyService.ts        # Screen time, bedtime curfews, app approvals
│   │       ├── usageService.ts         # UsageStats ingestion & WhatsApp safety metrics
│   │       ├── locationService.ts      # GPS tracking, freshness & Haversine geofences
│   │       ├── mediaService.ts         # Photo Picker vault with AES-256-GCM encryption
│   │       ├── sessionService.ts       # Live screen/camera/mic consent state machine
│   │       ├── auditService.ts         # Immutable audit trail with IP anonymization
│   │       └── dataRetentionService.ts # DPDP/GDPR export & Right to be Forgotten purge
│   ├── tests/
│   │   └── backend.test.ts         # 19 comprehensive backend unit & security tests
│   ├── package.json
│   └── tsconfig.json
│
├── android/
│   ├── build.gradle.kts            # Multi-module root Gradle build
│   ├── settings.gradle.kts         # Includes :core-model, :parent-app, :child-app
│   ├── gradle/
│   │   └── libs.versions.toml      # Modern Android dependencies & version catalog
│   ├── core-model/                 # Shared data contracts, models & serialization
│   ├── parent-app/                 # Kotlin + Jetpack Compose Parent Application
│   │   └── src/main/
│   │       ├── AndroidManifest.xml
│   │       └── java/com/familyguard/parent/
│   │           ├── FamilyGuardParentApp.kt
│   │           ├── data/api/ParentApiClient.kt
│   │           ├── ui/MainActivity.kt
│   │           ├── ui/theme/Theme.kt
│   │           └── ui/screens/Screens.kt
│   └── child-app/                  # Kotlin + Jetpack Compose Child Application
│       └── src/main/
│           ├── AndroidManifest.xml
│           ├── res/xml/device_admin_policies.xml
│           └── java/com/familyguard/child/
│               ├── FamilyGuardChildApp.kt
│               ├── service/FamilyGuardSupervisionService.kt
│               ├── service/ScreenCaptureService.kt
│               ├── service/DeviceAdminReceiver.kt
│               ├── service/ChildApiClient.kt
│               ├── ui/MainActivity.kt
│               ├── ui/theme/Theme.kt
│               └── ui/screens/ChildScreens.kt
│
├── web/
│   ├── index.html                  # Single-page dashboard container (17 pages)
│   ├── src/
│   │   ├── app.js                  # Modular dashboard client & WebSocket hook
│   │   └── styles.css              # Responsive commercial dashboard stylesheet
│   └── package.json
│
├── tests/
│   └── e2e_verification.test.ts    # 12 comprehensive end-to-end integration tests
└── README.md
```

---

## Verification & Test Execution

### 1. Run Backend Automated Test Suite (19 Tests)
```bash
node --experimental-strip-types backend/tests/backend.test.ts
```
**Results:** `19 PASS | 0 FAIL`

### 2. Run End-to-End Integration Suite (12 Tests)
```bash
node --experimental-strip-types tests/e2e_verification.test.ts
```
**Results:** `12 PASS | 0 FAIL`

---

## Security, Privacy & Google Play Compliance

1. **Child Consent State Machine**:
   - `PENDING` → `AWAITING_CHILD_APPROVAL` → `AUTHORIZED` → `EXECUTING` → `COMPLETED` / `REJECTED` / `EXPIRED` / `FAILED`.
   - Live Screen Sharing, Camera, and Audio sessions require affirmative child consent.
   - Visible, persistent system notifications remain active throughout live sessions.
2. **Privacy-Preserving WhatsApp Safety**:
   - Application usage duration tracked legitimately via Android `UsageStatsManager`.
   - Zero interception or extraction of private chats, message databases, or VoIP audio.
   - No use of Android Accessibility Services as a covert surveillance backdoor.
3. **Approved Gallery Sharing**:
   - Strict integration with the standard Android Photo Picker (`ActivityResultContracts.PickVisualMedia`).
   - Only user-selected photos are transmitted; unselected private gallery media is never scanned or accessed.
   - Encrypted at rest using AES-256-GCM.
4. **DPDP & GDPR Compliance**:
   - Automated data retention pruning for telemetry older than 30 days.
   - Full family data export in JSON format (Right to Data Portability).
   - Complete account and telemetry wipe (Right to be Forgotten).
5. **Vivo / Funtouch OS Compatibility**:
   - Explicit foreground service notification preventing aggressive OEM background kills.
   - Standard DevicePolicyManager administration for bedtime and remote locking.
