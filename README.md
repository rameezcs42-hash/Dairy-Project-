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
