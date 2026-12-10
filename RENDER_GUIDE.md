# Render par 400 users — sach, hisaab, aur step-by-step

> Sawal: *"Render par 400 users aasani se chal sakte hain to haan kyun nahi?"*
> Jawab document ke aakhir mein, sab se pehle **numbers** dekh lein.

---

## Pehle: 400 users ka asal hisaab

App har **12 second** mein server se `state` maangti hai (app khuli ho tab).
Maine asli payload measure kiya, 20 bookings aur offers ke saath:

| Role | Response size |
|---|---|
| Passenger | 6.1 KB |
| Driver | 0.9 KB |
| Operator | 0.7 KB |
| **Average** | **2.6 KB** |

### Bandwidth

| Kitne users app khuli rakhein | MB/din | **GB/mahina** |
|---|---|---|
| 400 (sab ek saath) | 7,219 | **211 GB** |
| 120 (peak realistic) | 2,166 | **63 GB** |
| 40 (roz ka average) | 722 | **21 GB** |

> **Render free ka bandwidth allowance: ~5 GB/mahina.**
> 40 users bhi 21 GB chahte hain — **free tier 4 din mein khatam**.

### Render Free ki asal limits (docs se, 2026)

| Cheez | Limit | 400 users ke liye |
|---|---|---|
| Spin down | 15 min idle → band | Har subah **1 minute** wait |
| **Instance hours** | **750/mahina** | Mahine mein 730 ghante hote hain → **sirf 20 ghante margin** |
| **Bandwidth** | **~5 GB** | 21-211 GB chahiye → **toot jayega** |
| **Filesystem** | **Ephemeral** | SQLite **har deploy/restart/spin-down par mit jata hai** |
| Free Postgres | 1 GB, **30 din baad expire** | Data **khatam** |
| Persistent disk | Paid only | Free par nahi |

### Faisla

> **Render free par 400 users: NAHI.**
> **Render paid ($7 web + Postgres) par: HAAN** — magar bandwidth ka bill alag.

**Free tier 20-40 logon ke test ke liye theek hai. 400 ke liye nahi.**

---

## Teen raste — aap ke liye kaunsa

| Rasta | Kharcha | 400 users | Aasani |
|---|---|---|---|
| **A. Render free** | Rs 0 | ❌ bandwidth + data loss | ⭐⭐⭐⭐⭐ |
| **B. Render + Neon Postgres** | **Rs 0** | ⚠️ data safe, bandwidth phir bhi tight | ⭐⭐⭐⭐ |
| **C. Pakistan VPS** | Rs 1,900/mo | ✅ 1 TB, kabhi nahi sota | ⭐⭐⭐ |

> **B** sirf tab jab test karna ho. **C** asli launch ke liye.

---

## Sab se pehle: Postgres lazmi hai (khud add kar diya)

Render par SQLite use karna **data loss** hai — har restart par file mit jati hai.
Isi liye maine `PgStore` bana diya:

```
DATABASE_URL set ho to Postgres
warna SQLite (local/VPS)
```

Aur ise **asli Postgres** par test kiya (PGlite = WASM mein asli Postgres):
`tests/pg_store.mjs` — **28 assertions**, poora booking flow, conflict detection,
corridor filter, idempotency. Sab pass.

Maine yahan tak verify kiya ke **cross-network Race contract** bhi kaam karta hai —
matlab do devices ek saath likhein to data kharab nahi hota.

---

## Screens dekhne ke liye

`docs/render/index.html` kholein — char screens, har ek par numbered annotation:

| Screen | Kya dikhta hai |
|---|---|
| `01-new-service.html` | Web Service kahan se chunein |
| `02-settings.html` | Root Directory `server`, Start Command, env variables |
| `03-live-url.html` | Live URL + `/api/health` ka jawab |
| `04-neon-database.html` | Neon connection string |

> **Yeh Render ke asli screenshots nahi hain** — is sandbox mein browser nahi hai.
> Yeh exact layout ke replicas hain: wohi fields, wohi jagah. Aap ke browser mein
> fonts/colors thode mukhtalif honge, magar har field ki jagah yahi hai.

---

## Step 1 — Account (5 min, card nahi chahiye)

1. `render.com` kholein
2. **Get Started** → **GitHub**
3. Authorize dabayein
4. Dashboard khul jayega

**Screenshot kya dikhega:** GitHub ka authorize page, phir Render dashboard
jis mein "New +" button upar right par.

---

## Step 2 — Database (Neon, free, card nahi)

Render ka free Postgres 30 din mein expire hota hai. **Neon** permanent hai.

1. `neon.com` → **Sign up** (GitHub se)
2. **Create project** → region: **Singapore** (Pakistan ke qareeb)
3. Connection string copy karein:
   ```
   postgresql://user:pass@ep-xxx.ap-southeast-1.aws.neon.tech/neondb?sslmode=require
   ```

**Screenshot kya dikhega:** Neon dashboard, "Connection string" box ke saath
jis mein `postgresql://...` likha hoga. "Copy" button dabayein.

> Neon free: 1 GB storage, 100 CU-hours — 400 users ke liye **kaafi**.

---

## Step 3 — Web Service (10 min)

Render dashboard mein:

1. **New +** → **Web Service**
2. **Build and deploy from a Git repository** → **Next**
3. Apna repo: `rameezcs42-hash/Dairy-Project-` → **Connect**
4. Settings bharein:

```
Name            : sawari-sindh
Region          : Singapore
Branch          : main
Root Directory  : server
Runtime         : Node
Build Command   : npm install
Start Command   : node index.mjs
Instance Type   : Free
```

5. **Advanced** dabayein → **Add Environment Variable**:

```
Key   : OPERATOR_PHONE
Value : 03xxxxxxxxx        ← apna number, isi se operator panel chalega
```

```
Key   : DATABASE_URL
Value : postgresql://...   ← Neon se copy kiya hua
```

**Aur teen (optional magar strong recommendation) — notification ke liye:**

```
Key   : VAPID_PUBLIC_KEY
Value : <npx web-push generate-vapid-keys se>
```

```
Key   : VAPID_PRIVATE_KEY
Value : <usi command se, PRIVATE kabhi commit na karein>
```

```
Key   : VAPID_SUBJECT
Value : mailto:aapka@email.com
```

In ke baghair app chalti rehti hai — bas nai booking par driver ko phone
notification nahin bajegi (app khuli ho to 4 second mein khud update ho jati hai).
Keys **ek dafa** generate karein aur unhi ko re-use karein; badalne par purane
subscriptions mar jayenge aur har driver ko dobara "Notification on karein"
dabana padega.

`npx web-push generate-vapid-keys` — 10 second, koi account nahin chahiye.

6. **Create Web Service**

**Screenshot kya dikhega:** "Your service is live 🎉" aur URL
`sawari-sindh-xxxx.onrender.com`.

---

## Step 4 — Test (2 min)

Browser mein:
```
https://sawari-sindh-xxxx.onrender.com/api/health
```

Aana chahiye:
```json
{"ok":true,"cities":["Karachi","Thatta","Makli","Hyderabad"]}
```

Agar yeh nahi aaya → **Logs** tab kholein, error dekhein.

---

## Step 5 — App ko us URL par point karein

`app/src/main/assets/start.html` line ~261:
```js
const LIVE_ORIGIN = "https://sawari-sindh-xxxx.onrender.com";
```

Phir build:
```bash
./gradlew assembleRelease -PapiOrigin=https://sawari-sindh-xxxx.onrender.com
```

> Build khud check karega ke dono match karte hain. Agar nahi, **build fail**.

---

## Step 6 — APK upload

Render par free instance ka disk **ephemeral** hai — APK upload karke chhod dein to
restart par gum. Do raste:

**A. Render ka paid disk** ($0.25/GB) — APK ke liye 1 GB kaafi
**B. APK Google Drive / GitHub Releases par** — landing page ka link wahan le jayein

> **Behtar: GitHub Releases.** Free, permanent, CDN ke saath.
> `gh release create v1.5 Sawari-Sindh-1.7.apk`

---

## 400 users ke liye asal sach

Render free **400 users nahi chalayega**. Teen wajahaat:

| # | Wajah | Nateeja |
|---|---|---|
| 1 | 5 GB bandwidth vs 21-211 GB zaroorat | **4 din** mein band |
| 2 | 750 instance hours, mahina 730 ghante | Ek extra restart = suspend |
| 3 | Ephemeral disk | SQLite har restart par **gum** (Postgres se hal) |

**Render paid** ($7/mo + $0.30/GB Postgres) par technically chal jayega,
magar bandwidth ka bill + $19 Postgres = **~Rs 7,000/mahina** — VPS se **mehnga**.

---

## Meri sifarish

```
Abhi test karna hai     →  Render + Neon (Rs 0) + 20-40 users
400 users launch karna  →  Pakistan VPS Rs 1,900/mo (1 TB, kabhi nahi sota)
```

VPS ka setup ek command hai:
```bash
DOMAIN=api.sawarisindh.pk OPERATOR_PHONE=03xxxxxxxxx bash server/deploy.sh
```

---

## Ek line ka khulasa

> Render free se **shuru karein** — 20-40 logon ka test, Rs 0.
> Magar **400 users Render free par nahi chalenge.**
> Postgres ab support hai, to data safe rahega — bas band ho jayega.
