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
