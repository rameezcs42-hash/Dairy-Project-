# Server, hosting aur operating — bilkul shuru se (naye banday ke liye)

> Aap ke sawal: *"mere paas server nahi, upload kahan hogi, operate kaise karunga?"*
> Ye document **isi** ka jawab hai. Voice notes: `audio/voice-note-10..12`.

---

## Pehle ek ahem baat — jo aap ko pata honi chahiye

Aap ke paas abhi **app ki UI hai, lekin us ka backend nahi**.

App ye 5 kaam server se karwati hai (main ne code se nikala):

| Kaam | Endpoint | Kya hota hai |
|---|---|---|
| Login | `pair/make`, `pair/redeem` | Phone ko account se jodna |
| Data lana | `state?...` | Bookings, wallet, offers, panel |
| Kuch save karna | `change` | Booking, offer, approve, top-up |
| Offers dekhna | `offers?trip=` | Passengers ko offers |
| Sign out | `logout` | — |

**Yeh server ka code repo mein maujood NAHI hai.** Jo live URL files mein likha hai
(`raahi-sindh-intercity.rameezcs42.chatgpt.site`) woh kisi doosri jagah bana hua hai.

### Iska matlab kya hai
| Cheez | Haal |
|---|---|
| **Practice mode** | ✅ Bilkul chalti hai (phone par data) |
| **Live booking** | ❌ Kabhi nahi chalegi — server chahiye |

> Agar aap ne abhi tak is doosre platform par server banaya hai, to aap ko do options hain.
> Agar nahi banaya, to aap ko banwana hoga — **app ka UI akela kaafi nahi hai.**

---

## Server kya hota hai (simple lafzon mein)

**Server = ek computer jo 24 ghante chalu rehta hai aur internet par baat karta hai.**

Aap ka phone app = **dukaan ka counter**.
Server = **record register jo counter ke peeche rakha hai**.

Agar register na ho:
- Passenger booking likhta hai → kahan likhe? (phone par, jo sirf usi ke paas hai)
- Driver ko wo booking kaise dikhe? (dikhegi nahi)
- Aap ko operator panel mein kaunsi booking dikhegi? (koi nahi)

**Practice mode** mein register **phone ke andar** hai. Isi liye wahan sab chalta hai,
magar **do log ek doosre ko nahi dekh sakte**. Server wohi register hai jo **sab ke saath share** hota hai.

---

## 3 cheezein jo aap ko chahiye

### 1. Code jo server par chalega (backend)
Yeh **Node.js** ya kisi bhi language mein likha ja sakta hai. Isme 5 endpoints chahiye
(upar table). Data database mein — SQLite ya Postgres.

> **Main yeh bana sakta hoon.** App ke saath match karta hua, isi repo mein.
> Bataiye, shuru kar doon.

### 2. Jagah jahan wo code chalega (hosting)
**3 raste hain — aap ke liye sab se aasan:**

| # | Rasta | Kharcha | Aasani | Kab chunein |
|---|---|---|---|---|
| **A** | **Render** ka free plan | **Rs 0** | ⭐⭐⭐⭐⭐ | **Shuru karne ke liye best** |
| B | Pakistan VPS (Ultahost / Truehost) | ~Rs 1,400/mo | ⭐⭐⭐ | Real users, apna control |
| C | DigitalOcean / Vultr | ~Rs 1,700/mo | ⭐⭐ | Baray scale ke liye |

**A — Render (free):** 512 MB RAM, 750 ghante/mahina, bilkul free, card ki zaroorat nahi.
⚠️ 15 minute koi na aaye to **so jata hai** aur pehla request ~1 minute leta hai.
100 users ke beta ke liye **theek hai** — bas subah pehla user thoda intezar karega.

**B — Pakistan VPS (~$5.5-8/mo):** Ultahost Dubai/Delhi, ya Truehost (PKR billing).
Apna IP, apna control, kabhi nahi sota. Paid users aane ke baad yahan jayein.

### 3. Naam jo log type karenge (domain)
`raahi-sindh-intercity.rameezcs42.chatgpt.site` — ye **aap ka nahi hai**. Kisi doosre platform ka hai.

Apna domain chahiye: `sawarisindh.pk` (~Rs 3,000-5,000/saal).

**Abhi zaroori nahi.** Shuru mein Render ka free URL chalega
(`sawari-sindh.onrender.com`). Users ko woh bhej dein. Baad mein domain laga lein.

---

## Step-by-step: bilkul zero se live tak

### Step 1 — GitHub account (5 min, free)
Aap ke paas pehle se hai ✅ (ye repo isi par hai)

### Step 2 — Render account (5 min, free)
1. `render.com` kholein
2. **"Sign up with GitHub"** dabayein — card ki zaroorat nahi
3. Bas. Account ban gaya.

### Step 3 — Backend code (ye main karta hoon)
Main repo mein `server/` folder banaunga:
```
server/
  index.js        ← 5 endpoints
  db.js           ← SQLite database
  package.json
  README.md       ← deploy karne ke steps
```

### Step 4 — Deploy (aap karenge, ~15 min)
1. Render dashboard → **"New +"** → **"Web Service"**
2. Apna GitHub repo chunein
3. Settings:
   ```
   Root Directory : server
   Build Command  : npm install
   Start Command  : npm start
   ```
4. **"Create Web Service"** dabayein
5. 3-5 minute mein URL milega: `https://sawari-sindh.onrender.com`
6. Browser mein khol kar dekhein — `{"ok":true}` aana chahiye

### Step 5 — App ko us URL se jodna (main karta hoon, 2 files)
```
app/src/main/assets/start.html   →  const LIVE_ORIGIN = "https://sawari-sindh.onrender.com"
app/src/main/java/.../RideClient.java →  static final String ORIGIN = "https://sawari-sindh.onrender.com"
```
Phir APK dobara build karein.

### Step 6 — Database
Render ka free Postgres **30 din baad expire** ho jata hai. Do raste:
- **SQLite** file server par (aasan, chhota scale) — magar Render par disk temporary hai
- **Render Postgres** paid ($6/mo) — 100+ users ke liye
- **Neon / Supabase** free Postgres — achi option

> Main **SQLite se shuru** karunga (bilkul free, 100 users ke liye kaafi),
> aur deploy guide mein Postgres par shift karne ka rasta likhunga.

---

## "Operate kaise karunga" — roz ka kaam

Ye ahem hai: **aap ko server se seedha wasta nahi**. Aap **app ke operator panel** se kaam karenge.

### Roz subah — app mein (phone se!)
```
App kholein → Account → Panel kholein
```
Wahan aap dekhenge:

| Screen | Aap kya karenge |
|---|---|
| **Driver approvals** | Naye driver ki gaari + plate dekh kar **Approve** |
| **Top-up approvals** | Driver ka receipt reference dekh kar **Approve** |
| **Fee aur payment** | Commission % aur per-day rate set karein |
| **Payment QR** | Apna QR upload karein |
| **Platform fees** | Kitni kamai hui |

**Yeh sab phone se ho jata hai. Laptop ki zaroorat nahi.**

### Server par kya dekhna hoga?
Bahut kam. Render dashboard par:
- **Logs** — agar app error de rahi ho
- **Restart** — agar band ho jaye
- **Usage** — kitne ghante chal raha hai

Bas. Rozana kuch nahi karna.

---

## Kitna kharcha hoga (asal numbers)

| Cheez | Beta (100 users) | Paid users aane ke baad |
|---|---|---|
| Hosting | Render free — **Rs 0** | VPS ~Rs 1,500/mo |
| Database | SQLite — **Rs 0** | Postgres ~Rs 1,700/mo |
| Domain | nahi chahiye | ~Rs 350/mo |
| **Total** | **Rs 0** | **~Rs 3,500/mo** |

100 users ke beta mein **aap ko ek rupya bhi kharch nahi karna**.

---

## Ye ghaltiyan na karein

| ❌ Ghalti | Kyun kharab |
|---|---|
| Free plan par real paying users | Sota hai, 1 min lagta hai |
| Domain na lena aur URL badalte rehna | Har baar APK dobara build |
| Render par SQLite + important data | Disk temporary hai, restart par ja sakta hai |
| Backup na rakhna | Data gaya to gaya |
| Server ko laptop par chalana | Laptop band = app band |

---

## Ab kya karein — seedha jawab

**Agar aap ne `raahi-sindh-intercity.rameezcs42.chatgpt.site` par pehle se server banaya hai:**
Woh chalta rahega. Apna domain lene ka plan banayein. Main us server ko nahi chhoo sakta —
woh doosri jagah hai, is repo se nahi.

**Agar aap ne server kabhi nahi banaya:**
Mujhe bata dein — main **backend bana deta hoon** (5 endpoints + SQLite + Render deploy guide).
Phir aap sirf 3 button dabayenge Render par aur app live ho jayegi.

---

---

# 450 members ke liye kya chahiye

## Pehle: repo ki asal haalat (7 Dec 2026 ko check ki)

| Cheez | Jo mila |
|---|---|
| `server/`, `backend/`, `api/` folder | ❌ **koi nahi** |
| Git history mein kabhi backend? | ❌ **10 commits, kabhi nahi thi** |
| `.github/workflows` (auto build) | ❌ **nahi hai** |
| Ready APK file repo mein | ❌ **nahi hai** (`find -name '*.apk'` = khali) |
| JDK / Android SDK sandbox mein | ❌ **nahi hai** |
| Live URL `raahi-sindh-intercity.rameezcs42.chatgpt.site` | ❌ **DOWN** — SSL handshake fail, HTTP 000 |

**Matlab saaf hai: backend nahi hai, aur jis host par depend kar rahe the wo bhi mar chuka hai.**

App ka design yeh hai:
```
APK ke andar  →  start.html (poori UI, offline chalti hai)  ✅
Bahar         →  LIVE_ORIGIN par 6 API calls               ❌  (URL down)
```
Isi liye app khulti hai, practice mode chalta hai, magar **asli booking nahi hoti**.
Aur `/Sawari-Sindh-1.2.apk` bhi usi maray hue host se aata tha — **koi download nahi kar sakega**.

## 450 members — asal hisaab

WhatsApp group mein 450 log hain. Sab install nahi karenge:

| Stage | Realistic |
|---|---|
| Group members | 450 |
| Woh jo link kholenge | ~150-250 |
| Woh jo **ChatGPT sign-in** kar payenge | **~30-60** ⚠️ sab se bara filter |
| Woh jo booking karenge | ~15-30 |

⚠️ **Sab se ahem baat:** app ka login **ChatGPT account** se hota hai
(browser mein sign-in → 5 minute ka pair code → app mein daalein).
450 aam logon mein se shayad **10%** hi yeh poora karenge.

> **Isi liye 450 members ko ek saath bhejna theek nahi.** 60-100 logon se shuru karein.
> Un 60 mein agar 15 drivers hon, to market chalega. Warna 440 logon ko khaali app milegi
> aur woh dobara nahi kholege.

## Server kitna load chalayega

App har **12 second** mein server se poochti hai (`setInterval(tick,12000)`), sirf jab app khuli ho.

| Cheez | 60 active users | 150 active users |
|---|---|---|
| CPU load | **bohat kam** (~5 req/s) | theek (~12 req/s) |
| Bandwidth | **~4 GB/mahina** | ~10 GB/mahina |

CPU kabhi masla nahi hoga. **Bandwidth asal masla hai.**

## Plan — kaunsa sahi hai

| # | Plan | Kharcha | 450 members ke liye | Faisla |
|---|---|---|---|---|
| A | **Render free** | Rs 0 | 5 GB/mahina limit, 15 min baad so jata hai | ❌ **bandwidth se toot jayega** |
| B | **Pakistan VPS** (Truehost / Ultahost / HosterPK) | **Rs 1,900–3,300/mo** | **1 TB transfer**, kabhi nahi sota, PKR billing, apna IP | ✅ **YAHI LEIN** |
| C | Fly.io free plan | ~$5/mo, **card chahiye** | Egress alag se charge, card Pakistani mein masla | ⚠️ backup |
| D | DigitalOcean / Vultr | ~$6/mo | Chalega, magar mehnga aur PKR nahi | ⚠️ theek |

### Lahore/Karachi ke liye sab se behtar: Truehost Cloud VPS 1
```
Rs 1,913.54 / mahina   (PKR billing — dollar ka jhanjhat nahi)
1 vCPU  ·  2 GB RAM  ·  50 GB SSD  ·  1 TB transfer
```
**Ek hi box par sab kuch chalega:**

| Kya | Kahan |
|---|---|
| Backend (6 API endpoints) | VPS par Node.js |
| Website / landing page | VPS par |
| **APK download link** | VPS par (`/Sawari-Sindh-1.2.apk`) |
| Database | VPS par SQLite (free) |

**Rs 1,914 mahina = poora system, apnay control mein, kabhi nahi sota.**

Alternatives: Ultahost Dubai ~$5.52/mo (24-month plan), HosterPK Rs 3,330/mo (2 vCPU, 4 GB, 8 TB).

## Tarteeb — kya pehle, kya baad mein

```
1. Backend banao            ← main karta hoon
2. VPS khareedein           ← aap (Rs 1,914)
3. Backend VPS par daalein  ← main guide doonga
4. LIVE_ORIGIN badlein      ← main karta hoon (2 files)
5. APK build karein         ← aap ke PC par (ya GitHub Actions)
6. APK VPS par upload       ← aap
7. 60 logon ko bhejein      ← aap (450 ko nahi!)
```

**Backend ke bagair 1-7 ka koi matlab nahi.** Server khareedna bhi fizool hai jab tak
server par chalne wala code na ho.

## Ek line ka khulasa

> **Server = woh register jahan sab log likhte hain.**
> Aap usay **kabhi chhooyenge nahi** — aap sirf **app ke Panel se** kaam karenge.
> Shuru mein **Render free** par Rs 0 mein chalega.
