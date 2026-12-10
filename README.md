# Sawari Sindh 1.9

Karachi, Thatta, Makli aur Hyderabad ke darmiyan poori gaari ki booking. Do hisse:

- **`app/`** — Android app. Poori UI aur booking engine `app/src/main/assets/start.html`
  mein hai, isi liye practice mode internet ke bagair chalta hai.
- **`server/`** — backend: phone + PIN accounts, booking API, landing page, privacy
  policy aur APK download. Ek Node process, ek SQLite file.

## Accounts: mobile number + 4 digit PIN

Koi browser step nahin, koi teesri platform ka account nahin. Naya user app khole,
naam aur mobile likhe, 4 digit PIN chune — bas. PIN scrypt se hash hota hai; paanch
ghalat koshishon ke baad us number par 15 minute ki rok lagti hai.

Har role ka apna account hota hai: passenger, driver, aur operator. Operator hona
sirf server ki `OPERATOR_PHONE` setting se mumkin hai — app se koi khud ko admin
nahin bana sakta.

## Do phones par pehli live booking

1. Server chalayein: `cd server && OPERATOR_PHONE=03xxxxxxxxx node index.mjs`
2. `app/build.gradle` mein `apiOrigin` server ke URL par set karein (ya
   `./gradlew assembleRelease -PapiOrigin=https://...`), phir APK build karein.
3. Dono phones par APK install karein. Har shakhs apna account banaye.
4. Driver **Driver** tab mein gaari aur number plate likhe. Operator **Account → Panel**
   se approve kare.
5. Operator panel mein commission % aur top-up hidayaat likhe.
6. Passenger booking kare; driver offer bheje; passenger offer confirm kare;
   pickup par 4 digit PIN driver ko de; ride ke end par cash fare ada ho.

## Fee ka hisaab

Shuruati platform fee 8%. Rs 3,000 fare par Rs 240 booking confirm hote waqt wallet
mein hold hota hai, cancel par release, completion par kat jata hai aur Rs 2,760
driver ki cash kamai banti hai. Operator fee badal sakta hai; pehle se bani booking
apni purani rate rakhti hai. Driver ki requests screen khuli ho to har 12 second
refresh hoti hai.

## Driver rating (1.5)

Musafir ride mukammal hone ke baad driver ko **1-5 sitare** aur chaho to 200 harf
tak tabsira de sakta hai. Yeh rating ek ride par sirf ek baar, sirf musafir de
sakta hai, aur sirf mukammal ride par.

Yeh sirf "score" nahin — musafir jab offers dekhta hai to har offer ke sath
driver ki **average rating aur kul ratings** dikhti hain, taake ek 5-star jhooti
tasveer na bana sake. Driver ko wohi numbers apne Driver tab par nazar aate hain,
sath aakhri tabsire bhi.

Rating se **paisa nahi badalta**: kiraya, commission aur wallet waise hi rehte
hain. Rule engine mein hain, server aur app dono par ek hi tarah:

| Cheez | Qanoon |
| --- | --- |
| Kaun | Sirf us ride ka musafir; driver khud ko rating nahin de sakta |
| Kab | Sirf `completed` ride par |
| Kitni baar | Ek ride par ek rating (dobara bheji to 409) |
| Sitare | Poora number 1-5; `3.4` ghalat hai, round nahin kiya jata |
| Driver id | Ride se aata hai, request se nahin |
| Tabsira | 200 harf tak, optional |

Test: `npm test` ka hissa — `tests/rating.mjs` (engine), `tests/rating_ui.mjs`
(asli `start.html` jsdom mein), `tests/rating_live.mjs` (HTTP).

## Driver earnings + booking filter (1.6)

**Kamai.** Driver tab par ek button se poora hisaab: aaj, pichlay 7 din, is
maheene aur zindagi bhar ki kamai. Har number ka hisaab **mukammal rides se
nikalta hai** (kiraya − platform fee), alag se koi counter save nahin hota — is
liye refund ya backfill par total aur rides kabhi alag nahin po saktay.

- Sirf `completed` rides ginti hain: khuli request, cancel booking ya chal rahi
  ride se kamai nahin banti.
- Din/maheena **Karachi waqt (UTC+5)** par, is liye raat 12:10 par khatam hui
  ride "aaj" mein aati hai, kal mein nahin.
- Per-day plan par commission **0** dikhti hai — jo kati hi nahin.
- `GET /api/earnings` par bhi yeh hisaab milta hai (sirf approved driver).

**Booking filter.** "Meri bookings" par chips aur route search:

| Filter | Kya karta hai |
| --- | --- |
| Sab / Khuli / Confirm / Chal rahi / Mukammal / Cancel | Status ke mutabiq |
| Sab waqt / Aane wali / Guzri | Waqt ke mutabiq |
| Route search | "hyderabad" likhein to bhi chalega, chhote harf aur `→` ke baghair |

Expired request "Khuli" mein nahin, "Cancel" mein dikhti hai — warna passenger
kisi murda booking ko tap karta rehta.

## Raseed (1.7)

Har mukammal ride ki ek **raseed** bantee hai — us lamhe ki tasveer, jo baad mein
badalti nahin.

Yeh farq ahem hai. Baqi chaar screens (booking, wallet, kamai, admin) **zinda**
rows parhte hain: fee badle, settings badlein, to woh badal jate hain. Raseed us
waqt ke numbers **freeze** kar deti hai, kyunke passenger driver ko fare ki
wajah dikhata hai aur driver platform ko fee ka hisaab.

| Cheez | Kahan se |
| --- | --- |
| Raseed kab bantee hai | `finish` par, usi transaction mein (ride fail ho to raseed bhi nahin) |
| Number kab badalta hai | **Kabhi nahin** — fee/rate baad mein badlein to bhi purana |
| Kaun dekh sakta hai | Us ride ka musafir, us ka driver, aur operator |
| Kaun nahin | Baqi sab (403) |
| Kya dikhta hai | Kiraya, fee + rate, net kamai, driver + gaari + plate, dono ke naam, pickup/drop, waqt |
| Share | `navigator.share` (WhatsApp) — phone par, warna clipboard |
| Print | `window.print()` — print stylesheet sirf raseed chhaapta hai |

`GET /api/receipt/:id` par bhi milti hai.

## Booking ki khabar aur share link (1.9)

Group mein booking daalne se driver ko pata nahin chalta tha jab tak app kholi na
jaye. Do cheezein ise theek karti hain.

### 1. Notification — app band ho to bhi

Driver ke account screen par **"Notification on karein"** ka button hai (sirf
verified drivers ko dikhta hai). Dabaane par:

```
Browser permission → Push subscription → server par save
                                            ↓
                            nai booking par har verified driver ko push
```

- **Sirf verified drivers** ko jati hai. Jo abhi review mein hain, unhein nahin.
- **Corridor filter**: driver ne agar apna rasta (cityFrom/cityTo) set kiya hai to
  sirf usi raste ki bookings aati hain.
- **Ek booking = ek notification.** `tag` trip id par set hai, is liye teen phone
  wale driver ko teen notification nahin milti.
- **App band ho to bhi aati hai** — `sw.js` service worker Android mein zinda
  rehta hai.
- Notification par tap karne se seedha **Driver screen** khulti hai.

**Setup (optional):** `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` env variables.
In ke baghair app chalti rehti hai, bas push bhejne ki koshish hi nahin hoti —
`tests/push.mjs` isi no-op raste ko test karta hai taake keys bhoolne se koi
booking fail na ho.

### Operator ka Bookings tab

Panel mein har booking dikhti hai — khuli, confirm, chal rahi, mukammal,
cancel. Chips se filter, ek search box (naam / number / booking ID).

**Booking par tap karein** to poori tafseel khulti hai:

| Block | Kya |
| --- | --- |
| Stages | Book hui → Offer aaye → Driver chuna → Safar shuru → Mukammal |
| Musafir | Naam, tap-to-call number, pickup, drop, gaari kitni dair, sawari |
| Driver | Naam, number, PIN |
| Paisa | Kiraya, platform fee, driver ka net |
| Driver offers | Sab offers price ke hisaab se, chuna hua wala ✓ ke sath |

Yeh screen **sirf dekhne ke liye** hai. Engine mein operator ki taraf se booking
cancel karne ka rasta maujood nahin — aur page mein aisa button daalna ka matlab
hota ke operator ka ikhtiyar qanoon ke bajaye UI mein rehta hai.

### 2. "Driver ko WhatsApp par bhejein"

Open booking ki tafseel par ek button hai. Ek tap par booking ka text WhatsApp
share sheet mein chala jata hai:

```
Sawari Sindh booking
Karachi se Thatta
Waqt: 08/12/2026, 07:00
Kiraya: Rs 1500
Sawari: 3
Offer dene ke liye: https://...
Booking ID: t-4821
```

Operator Settings mein **group link** daal dein to woh bhi message mein shamil ho
jata hai. Yeh free hai — koi API, koi per-message charge nahin.

### 3. Naye user ke liye ek tap

Welcome screen ab do hisson mein hai: pehle **"Booking form kholein (bina
account)"**, phir account. `?practice=1`, `?try=1` ya `?demo=1` se seedha booking
form khulta hai — WhatsApp group mein share karne ke liye yahi link behtar hai,
kyunke us par install bhi nahin karna parta.

Polling 12s se **4s** kar di: nai booking char second mein dikh jati hai.

## Driver documents aur verification (1.8)

Pehle "approved" hona hi sab kuch tha, aur approval ka koi saboot na tha — driver
gaari ka naam likh deta aur operator haan keh deta. Ab **register karna** aur
**verified hona** do alag cheezein hain. Sirf documents ki manzoori driver ko
rides lene deti hai.

### Driver kya bhejta hai

| Document | Kab chahiye |
| --- | --- |
| CNIC (aage + peeche) | Hamesha |
| Driving licence (tasveer) | Hamesha |
| Gaari ke documents | Hamesha |
| Licence **number + expiry date** | Hamesha — register karte waqt hi |

Chaar tasveerein apradh nahin, magar woh lena zaroori hai: platform ka poora
bharosa is baat par hai ke gaari chalane wala qanooni taur par gaari chala sakta hai.
Tasveerein browser mein data URL ban jati hain (1.5 MB se bari nahin), is liye app
ko koi naya upload server nahin chahiye.

### Driver ke chaar haal

| Haal | Matlab | Ride le sakta hai? |
| --- | --- | --- |
| `unregistered` | Account hai, gaari/CNIC nahin diya | Nahin |
| `docs_pending` | Sab bhej diya, operator ka intezar | Nahin |
| `verified` | Operator ne tasdeeq ki | **Haan** — bashart-e-live licence |
| `docs_rejected` | Operator ne wajah ke sath wapas kiya | Nahin, dobara bhejna hoga |

Purane `approved` / `pending` / `rejected` rows khud-ba-khud naye naam par aa
jate hain, is liye purana data ban nahin hota.

**Suspend** alag cheez hai. `accountStatus: "suspended"` (wajah ke sath) verified
driver ko bhi rook deta hai — operator isay alag tab mein dekhta hai, taake
"documents theek nahin" aur "driver masla hai" mil na jayein.

### Licence ki muddat

Expiry date **register karte waqt** save hoti hai, aur **har** ride (offer, select,
start) par check hoti hai. Muddat khatam to:

> Driving licence ki muddat khatam ho chuki hai. Nai licence se dobara tasdeeq karwayein.

Driver ko block karne ke bajaye app usay **renewal form** dikhata hai — naya number,
nayi expiry, nai tasveer. Renewal karne par status `verified` hi rehta hai (nayi
manzoori ka intezar nahin), kyunke document pehle hi manzoor ho chuka hai.

### Operator ka panel

Panel ab tabs mein hai, taake ek hi lambe page par chaar cheezein na hon:

`Documents` (review queue, tasveer dekhne ke sath) · `Drivers` (verified roster,
suspend/unsuspend) · `Money` (top-ups, commission) · `Settings` (rate, QR)

Reject karte waqt **wajah likhna zaroori** hai (kam az kam 3 harf) — driver ko wohi
wajah dikhti hai, warna usay pata hi nahin chalega kya theek karna hai.

Tasveerein `GET /api/driver-doc/:id/:kind` se milti hain — sirf operator, aur sirf
chaar qismon ke liye. Baqi koi driver ki CNIC nahin dekh sakta.

### Security note

Driver ka `profile` row hi sach hai. Server ka `preAuthorise` ab **engine ke
`driverStateOf`/`isSuspended`** call karta hai, apna alag check nahin rakhta —
warna dono jagah ka niyam alag ho jata hai (aur version 1.8 se pehle ho chuka tha:
engine ne `verified` maan liya tha jabke HTTP layer `approved` dhoond raha tha).

## Build

Java 17, Android SDK 36, Gradle 8.11.1, AGP 8.9.1. Release signing ke liye
`keystore.properties` chahiye — dekhein `COMMERCIAL_RELEASE_STEPS.md` B2.

```bash
npm test                 # 645 assertions, 22 suites
npm run sync-engine      # start.html ka engine server/lib/engine.js mein laayein
npm run api              # backend chala kar http://localhost:3000 kholein
npm run preview          # preview/ mein screen HTML banayein
```

`start.html` ka `LIVE_ORIGIN` aur Gradle ka `apiOrigin` ek doosre se match karna
lazmi hai — build khud rok deta hai agar dono alag hon.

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
- `tests/rating.mjs` - 31 assertions on driver ratings: passenger-only, completed
  rides only, whole stars 1-5, one rating per trip, the running average, and the
  trust signal on offers. Money and ride status are untouched by a rating.
- `tests/rating_ui.mjs` - 25 assertions driving the real `start.html` in jsdom:
  the star picker fills in on tap, the form disappears once rated, and the
  driver's average shows on the offers list and the driver tab.
- `tests/rating_live.mjs` - 22 assertions over HTTP: a full ride through the
  public API, then the rating rules enforced by the running server.
- `tests/earnings.mjs` - 54 assertions: earnings are derived from completed
  rides only, the Karachi day boundary, the 7-day window, the per-day plan, and
  that reading earnings never moves the wallet.
- `tests/earnings_ui.mjs` - 22 assertions on the Kamai screen in jsdom.
- `tests/ride_filter.mjs` - 32 assertions: the filter chips, the empty states, and
  live route search that survives a re-render.
- `tests/receipt.mjs` - 40 assertions: the receipt is written at completion,
  stays frozen when the fee is raised afterwards, and only the two parties can
  read it.
- `tests/receipt_ui.mjs` - 36 assertions on the receipt screen, the share text
  and the print hook.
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

## No domain? That is fine, but HTTPS is not optional

The app sets `usesCleartextTraffic="false"`, so it cannot talk to a plain `http://`
origin at all: no domain and no certificate would mean a silently dead app.

`DOMAIN_OPTIONS.md` covers the four ways through, cheapest first:

1. **IP certificate** - Rs 0. Let's Encrypt now issues for a bare public IPv4 on
   the shortlived profile, so `DEPLOY` puts HTTPS on `https://<server-ip>` with no
   domain at all. `server/deploy.sh` does this automatically when `DOMAIN` is empty.
2. **DuckDNS** - Rs 0, a real hostname. `DUCKDNS_NAME=sawari DUCKDNS_TOKEN=... bash deploy.sh`.
   Chosen over `sslip.io`/`nip.io` because those share one Let's Encrypt budget
   across every user - it was exhausted in February 2026 - while `duckdns.org`
   is on the Public Suffix List, so each name gets its own.
3. **A real domain** - ~Rs 3,000/year, required before Play Store but not now.
4. **IP now, domain later** - what most people should do.

`app/build.gradle` now **refuses to build a release** against the placeholder
`api.sawarisindh.pk`: shipping an APK that cannot reach a backend is worse than
shipping nothing.

## Deploying to a VPS (recommended for real users)

`VPS_GUIDE.md` covers buying, de-risking and running a Pakistani/Asian VPS from a
**phone**: which providers, why Singapore or India rather than Germany (60 ms vs
140 ms), Termius instead of a laptop, and one deploy command:

```bash
curl -fsSL https://raw.githubusercontent.com/rameezcs42-hash/Dairy-Project-/main/server/deploy.sh -o deploy.sh
DOMAIN=api.sawarisindh.pk bash deploy.sh
```

`server/deploy.sh` installs Node 22, clones the repo, runs the service under
systemd as `www-data`, puts Caddy in front for automatic HTTPS, opens the
firewall, and refuses to finish until `/api/health` answers. Safe to re-run.

## Deploying to Render

`RENDER_GUIDE.md` has the honest maths on whether Render's free tier can carry
400 users (it cannot: ~5 GB/month of bandwidth against 21-211 GB of real demand,
plus a 750-hour allowance narrower than a month), the step-by-step deploy, and
`docs/render/` with four annotated screens.

`DATABASE_URL` switches the server to Postgres. That matters on any PaaS: a Free
web service has an **ephemeral filesystem**, so a SQLite file is wiped on every
deploy, restart and idle spin-down. `server/lib/store.mjs` ships both adapters;
`tests/pg_store.mjs` verifies the Postgres one against a real Postgres engine.

## Backend: it exists now

`server/` is the missing half of the app: phone + PIN accounts, the booking API,
the landing page and the APK download, all in one Node process over SQLite.

```bash
cd server && OPERATOR_PHONE=03xxxxxxxxx node index.mjs
```

The booking rules are **not** reimplemented. `npm run sync-engine` copies the
engine block out of `start.html` and `server/lib/engine.js` is generated from it,
so commission maths, wallet holds, the pickup PIN and the trip state machine are
byte-identical on the phone and on the server. A test fails if they drift.

Accounts are a mobile number plus a 4-digit PIN, scrypt-hashed and throttled after
five wrong tries. No browser, no third-party sign-in, no account on anyone else's
platform. See `server/README.md` for routes, environment variables, the VPS
deploy script, and backups.

Play Store requirements this also closes: in-app account deletion (with session
revocation and a tombstoned profile), a served privacy policy, and no location,
contacts, camera or SMS permissions at all.

## Server: the old guide (superseded)

`SERVER_GUIDE.md` was written when the backend did not exist and explained what a
server is. It is still useful background but its conclusion - "the backend needs
to be written" - no longer applies.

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

## What is where

| Path | What it is |
|---|---|
| `app/` | the Android app; the whole UI and engine live in `app/src/main/assets/start.html` |
| `server/` | backend, landing page, privacy policy, deploy script |
| `tests/` | 645 assertions across 22 suites, `npm test` |
| `audio/` | Roman Urdu voice notes for every step |
| `preview/` | generated screen previews, git-ignored |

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
