# Sawari Sindh Android 1.2

Karachi, Thatta, Makli aur Hyderabad ke darmiyan poori gaari ki booking. Yeh Android Studio project phone app ka source hai. Live bookings, approvals aur wallet isi project se judi hui online service mein save hote hain. Practice mode phone par alag data rakhta hai.

## Do phones par pehli booking

1. Dono phones par APK install karein. Android 8 ya uske baad aur updated Android System WebView istemal karein.
2. Har shakhs **Live account kholein** se apna ChatGPT account sign in kare. Browser se milne wala pair code apni app mein **Phone link karein** ke zariye daale. Phir naam aur mobile number save kare.
3. Driver **Driver** tab mein gaari ka model aur number plate submit kare. Operator apne registered owner account mein **Account → Panel kholein** se licence aur gaari check karke approve kare.
4. Operator panel mein apni top-up payment hidayaat likhe. Driver payment ke baad receipt reference de. Operator asal transfer dekh kar approval de. Live wallet zero se shuru hota hai.
5. Passenger pickup aur drop shehar, jagah aur kiraya de. **Abhi** ya **Advance booking** select kare. Driver isi route ki request khol kar apna fare aur gaari ke masroof rehne ka andaza bheje.
6. Passenger offer confirm kare. Pickup par apna chaar digit PIN driver ko de. Ride ke end par passenger agreed cash fare driver ko de aur driver completion confirm kare.

## Fee ka hisaab

Shuruati platform fee 8% hai. Rs 3,000 fare par Rs 240 confirm booking ke waqt reserve hote hain. Cancel booking par reserve release hota hai. Completion par Rs 240 wallet se kat-te hain aur Rs 2,760 driver ki cash kamai banti hai. Operator fee badal sakta hai. Pehle se bani booking apni purani rate rakhti hai. Driver requests screen khuli ho to 12 second ke waqfe se refresh hoti hai.

## Android Studio

Project folder khol kar Java 17, Android SDK Platform 35 aur Android Gradle Plugin 8.7.3 ke saath sync karein. Gradle 8.9 distribution ka SHA-256 wrapper properties mein diya gaya hai. Linux/macOS par `./gradlew assembleDebug` ya Windows par `gradlew.bat assembleDebug` chalayein. Debug APK app/build/outputs/apk/debug mein milti hai. Release update ke liye owner ki alag signing backup file istemal karein. Gradle wrapper Gradle 8.9 ke Apache-licensed source se build kiya gaya hai.

Native activity Android WebView mein bundled welcome aur practice screens chalati hai. HTTPS par live service khulti hai. Sign-in mobile browser mein hota hai. Java files app/src/main/java/pk/raahi/sindh aur bundled practice interface app/src/main/assets/start.html mein hain. Android app sirf internet permission maangti hai. Server par payment references aur driver applications operator review karta hai.

Live service aur APK download: https://raahi-sindh-intercity.rameezcs42.chatgpt.site/

Android package 1.2: pk.raahi.sindh.rides. Agar pehla 1.0 preview pehle hi install hai to Sawari Sindh 1.2 apni alag installation banati hai. Version 1.1 ke liye yeh isi package aur signing key ke saath update hai. Wohi live account link karne par online rides aur wallet milte hain. Purane practice records usi preview mein rehte hain.

## WebView compatibility fixes (1.2.1)

The app normally runs from `file:///android_asset/start.html`, where the browser
origin is `null`. Three defects broke that path and are fixed in this branch:

| Bug | Symptom on a real phone | Fix |
|---|---|---|
| `IndexedDB` denied / blocked on `file://` | Tapping **Practice mode** never opened - the app stayed on the welcome screen forever | `DeviceRecords.open()` now falls back to a localStorage-backed store (`MemoryRecords`) with the identical API, plus a 2.5 s watchdog for WebViews that never fire a callback |
| `history.pushState()` throws `SecurityError` when `document.origin === "null"` | Every screen change (Safar, Bookings, Driver, Wallet) threw and could not navigate | `keepPage()` and the `leavePractice` handler wrap the History API in `try/catch` |
| `after:now-2*HOUR` filter on open trips | **Advance bookings more than 2 hours old disappeared from the driver market** even though they were still valid until pickup + 15 min | Removed; expiry is already enforced by `activeAt: now` (`expires > now`) and `openNow()` |

### Verification

```bash
npm install          # jsdom, dev-only
npm test             # all three suites
```

- `tools/engine_test.mjs` - 53 assertions against the real engine extracted from
  `start.html` (booking, offers, confirmation, PIN start, completion, cancel,
  wallet top-ups, operator approvals, fee snapshotting, privacy, advance bookings).
- `tests/webview_sim.mjs` - boots the page with `file://` origin, IndexedDB
  denied and `pushState` throwing; verifies practice mode still opens.
  On the pre-fix file this test fails.
- `tests/e2e.mjs` - 11 assertions: book -> switch to driver -> quote ->
  switch to passenger -> accept -> PIN issued, all under the same constraints.

### Building

The Gradle build itself still needs a machine with network access to
`dl.google.com` / Maven (unavailable in this sandbox), so the APK must be
rebuilt locally:

```bash
./gradlew assembleDebug      # output: app/build/outputs/apk/debug/app-debug.apk
```

`compileSdk 35`, `minSdk 26`, `targetSdk 34`, AGP 8.7.3, Gradle 8.9.

## Payment module update (1.3)

Three new capabilities on top of the existing commission model. Everything is
stored in the same `config`/`profile` records the app already used, so existing
installs keep working untouched.

### 1. Dual payment: commission **or** fixed per-day

Drivers choose at runtime from **Wallet → Payment plan**:

| Mode | What the driver pays | Where it is enforced |
|---|---|---|
| Commission (default) | `rate`% of each ride's fare, reserved on booking and charged on completion | `feeFor()` → `moneyFee()` |
| Fixed per-day | **Rs 0 per ride** while a 24 h plan is live | `feeFor()` returns `0` |

The admin sets the per-day price in **Operator panel → Fee aur payment details →
Fixed per-day rate (Rs)**. Buying is a normal top-up with `plan: "day"`, so it
flows through the existing receipt-reference → operator-approval path (no
driver can self-activate a plan).

Switching is guarded: `payMode` refuses `day` unless a live plan exists, and a
lapsed driver is blocked from quoting with *"Per-day plan khatam hai"*.

### 2. 24-hour auto-expiry

`planUntil = approval time + 24 h`, stored on the driver profile.

- Expiry is **computed on read** (`planActive(p, now)`), so it is exact and needs
  no background job, alarm or `setInterval` — nothing to keep running.
- Extending an unexpired plan stacks from the current expiry, not from now.
- Approving a plan **does not touch the wallet balance** (it is access, not credit).
- After expiry: quotes are refused, `state.plan.active` becomes `false`, and the
  wallet card turns red with *"Plan expire ho gaya — naya plan lein"*.

### 3. Dynamic QR code

`settings.qr` holds the admin's QR image; the wallet screen renders it inside a
fixed 196×196 placeholder box (`.qr-box`), so the layout never shifts.

- Upload from the panel: pick a file (≤150 KB, read with `FileReader` into a data
  URL) **or** paste base64 / a data URL into the textarea.
- `normaliseQr()` only accepts `data:image/png|jpeg|jpg|webp|gif;base64,…` or bare
  base64 (≤20 000 chars). `javascript:` and HTML payloads are rejected, and the
  value is HTML-escaped again at render time — no markup can reach the WebView.
- With no QR configured, the box shows *"QR code abhi set nahin"* instead of
  collapsing.

### Tests

```bash
npm test    # 131 assertions across 5 suites
```

| Suite | Assertions | Focus |
|---|---|---|
| `tools/engine_test.mjs` | 53 | Original booking/wallet engine still intact |
| `tools/payment_test.mjs` | 38 | Dual mode, plan maths, 24 h expiry, QR validation |
| `tests/webview_sim.mjs` | — | file:// + IndexedDB-denied boot |
| `tests/e2e.mjs` | 11 | Book → quote → accept → PIN |
| `tests/payment_ui.mjs` | 29 | Plan card, QR placeholder/render/removal, admin controls |

### Not done (by design)

The QR is stored as an **image**, not as a `UPI:`/`Easypaisa:` payload string, so
scanning it does not pre-fill an amount in the payer's app. If you want a
scannable payment payload instead of a picture of your QR, say so — it is a
small change to store the raw string and render it client-side.

## Release signing

`keystore.properties` (git-ignored) drives the release signing config:

```properties
storeFile=sawari-release.jks
storePassword=...
keyAlias=sawari
keyPassword=...
```

Behaviour worth knowing:

- **No keystore = release build fails with a clear message.** It does not silently
  produce an unsigned artefact that Play Store would bounce. The check runs in
  `gradle.taskGraph.whenReady` and only fires for release tasks, so
  `assembleDebug` keeps working on any machine.
- **Passwords are never in the build file** - only read from the properties file.
- `minifyEnabled` + `shrinkResources` are on for release, with keep rules for the
  three classes the manifest/framework instantiate (`MainActivity`, `RideClient`,
  `QrFileChooser`). Without those, an R8 release build crashes on launch.
- `applicationId` is deliberately **not** suffixed for debug: the WebView origin
  and the existing install must stay identical between build types.

## Toolchain upgrade (API 36)

Google Play has required **API 36** for new apps and updates since 31 Aug 2026,
so the build pins were raised:

| | Before | After |
|---|---|---|
| `compileSdk` | 35 | **36** |
| `targetSdk` | 34 | **36** |
| AGP | 8.7.3 | **8.9.1** (min for API 36) |
| Gradle | 8.9 | **8.11.1** (AGP 8.9.1 requirement, sha256 pinned) |
| `versionCode` / `versionName` | 3 / 1.2 | 4 / 1.3 |
| Java compile target | unset | 17 |

Raising `targetSdk` to 36 has a non-obvious consequence: **on Android 16
`onBackPressed()` is never called** (predictive back is on by default). The old
`MainActivity.onBackPressed()` was the only thing wiring the hardware back button
to `WebView.canGoBack()`, so back navigation would silently die.

`MainActivity` now:
- registers an `OnBackInvokedCallback` on API 33+ (the supported path) and
  unregisters it in `onDestroy()`,
- keeps `onBackPressed()` for API 26–32 where the new dispatcher does not exist,
- does **not** use the temporary `enableOnBackInvokedCallback="false"` opt-out.

## QR file chooser fixed

The `<input type="file">` added in 1.3 did nothing inside the WebView: a WebView
drops file chooser requests unless the embedder answers `onShowFileChooser()`.

`QrFileChooser` (a `WebChromeClient`) now:
- overrides `onShowFileChooser()`, restricts the picker to `image/*`,
- wires `startActivityForResult` / `onActivityResult`,
- returns `null` instead of leaking the callback when a previous picker is still
  open or the chooser throws,
- handles multi-select via `ClipData`.

State is lost if the activity is recreated while the picker is open (no
`onSaveInstanceState` for the pending callback). Rare, and the user just picks
the image again.

## Server: where it lives and how you operate it

`SERVER_GUIDE.md` explains, in beginner terms, that the app's **backend code is not
in this repo** - the UI calls five endpoints (`pair/make`, `pair/redeem`, `state`,
`change`, `offers`, `logout`) that live on someone else's host. Practice mode works
fully offline; live booking needs a server.

It also covers the three things needed (backend code, hosting, domain), the
free-vs-VPS cost comparison, a step-by-step Render deploy, and - importantly - that
day-to-day operation happens in the **in-app operator panel**, not on the server.
Voice notes: `audio/voice-note-10..12`.

**Audit result (checked against the repo and the live host):** there is no
backend in this repository, and never was in its 10 commits. No `server/`,
`backend/` or `api/` directory, no GitHub Actions workflow, no built APK, and
no JDK or Android SDK in this environment. The `LIVE_ORIGIN` the app points at
(`raahi-sindh-intercity.rameezcs42.chatgpt.site`) is dead - SSL handshake fails,
HTTP 000 - so sign-in, live bookings and the APK download link all fail; only
practice mode works, since `start.html` ships inside the APK.

`SERVER_GUIDE.md` also models the 450-member WhatsApp group: ~150-250 open the
link, only ~30-60 get past the ChatGPT sign-in, so a staged 60-100 rollout beats
blasting all 450. Load math: the app polls every 12 s, so 60 concurrent users is
~5 req/s and ~4 GB/month - CPU is never the constraint, bandwidth is. That rules
out Render's free tier (5 GB cap, sleeps after 15 min) and points at a Pakistani
VPS with 1 TB transfer, e.g. Truehost Cloud VPS 1 at Rs 1,913.54/mo which also
hosts the backend, landing page, APK download and database in one box.

Voice notes: `audio/voice-note-13..15`.

## Running a 100-user beta before Play Store

`BETA_100_USERS.md` is the practical guide: role breakdown (needs ~15-20 drivers,
not just passengers), the pair-code sign-in flow users actually go through, how
to share one link instead of attaching APKs in WhatsApp groups, and the daily
checks for the first 48 hours. Voice notes: `audio/voice-note-07..09`.

## Commercial release

`COMMERCIAL_RELEASE_STEPS.md` has the full, repo-specific release roadmap and a
printable checklist. Voice notes are in `audio/` (Urdu, 4 parts).

Two blockers found that are not obvious from the code alone:

1. **`targetSdk 34` will be rejected by Play Console.** Google requires API 36 for
   new apps and updates since 31 Aug 2026 — that date has passed. Bumping to 36
   also breaks `onBackPressed()` (Android 16 dispatches nothing there), so the
   activity needs `OnBackInvokedDispatcher` or a temporary
   `enableOnBackInvokedCallback="false"`.
2. **`onShowFileChooser` is missing.** The QR upload input added in 1.3 cannot
   open a file picker inside the WebView without it. Base64 paste works; file
   upload does not.
