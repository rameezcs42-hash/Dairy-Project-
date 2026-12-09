# Domain nahin hai — kya karein

> Chhoti si khabar: **domain na hona blocker nahi hai.** Magar ek cheez **lazmi** hai:
> **HTTPS**. Wajah neeche.

---

## Pehle: HTTPS lazmi kyun hai

App ke manifest mein:

```xml
android:usesCleartextTraffic="false"
```

Iska matlab: **app kabhi `http://` se baat nahi karegi.** Agar server plain HTTP par
ho, app ka koi bhi request fail hoga — login bhi, booking bhi. Bilkul khamoshi se.

> Yeh security ke liye sahi hai (warna koi bhi beech mein data parh sakta hai).
> Magar iska natija: **HTTPS ke bagair app bilkul bekaar hai.**

Achhi khabar: **HTTPS ke liye domain lazmi nahi.** 2026 mein Let's Encrypt
**khaali IP address** par bhi certificate deta hai (shortlived profile, ~6 din,
Caddy khud renew karta hai).

---

## Kya-e-Kya

| Cheez | Lazmi? | Kharcha |
|---|---|---|
| HTTPS | ✅ **lazmi** | Rs 0 |
| Domain | ❌ nahi | Rs 0 – 4,500/saal |
| Static IP | ✅ lazmi (VPS mein milta hai) | included |

---

## Char options — aap ke liye

### Option 1 — IP certificate (Rs 0, abhi kaam karta hai)

Kuch nahi khareedna. VPS lein, deploy script chalayein, bas:

```bash
cd /root && curl -fsSL https://raw.githubusercontent.com/rameezcs42-hash/Dairy-Project-/main/server/deploy.sh -o deploy.sh && bash deploy.sh
```

Domain khaali chhodein → script khud IP par HTTPS laga dega:

```
https://203.0.113.45/api/health     ✅
https://203.0.113.45/               ✅ landing page
```

**Faida:** aaj kaam kar jayega, zero kharcha, zero setup.
**Nuqsan:** URL yaad rakhna mushkil. IP badla to APK dobara build.
**Kis ke liye:** aap aur 5-10 test users.

> ⚠️ IP certificate ~6 din ka hota hai. Caddy khud renew karta rehta hai **magar
> VPS par Caddy ka data folder mitna nahi chahiye**. Deploy script iska khayal rakhta hai.

---

### Option 2 — DuckDNS (Rs 0, 10 minute) ⭐ **mera mashwara for beta**

Free subdomain, hamesha ke liye. `sawarisindh.duckdns.org` jaisa naam.

**Setup (phone se):**

1. `duckdns.org` kholein → **Sign in with GitHub / Google / Twitter**
2. Naam likhein: `sawarisindh` → **add domain**
3. **current ip:** mein apna VPS IP daalein → **update ip**
4. Upar aap ka **token** dikhega — copy karein

**Deploy:**

```bash
cd /root && curl -fsSL https://raw.githubusercontent.com/rameezcs42-hash/Dairy-Project-/main/server/deploy.sh -o deploy.sh && DUCKDNS_NAME=sawarisindh DUCKDNS_TOKEN=aapka-token bash deploy.sh
```

Bas. Result:

```
https://sawarisindh.duckdns.org/api/health   ✅
https://sawarisindh.duckdns.org/             ✅
```

**Faida:** asli naam, free, permanent, trusted HTTPS.
**Nuqsan:** professional nahi lagta — `.duckdns.org` business ke liye ajeeb hai.
**Kis ke liye:** beta testing, 60-100 users.

> 🎯 **Kyun DuckDNS aur sslip.io nahi?** `sslip.io` aur `nip.io` free hain magar
> **sab users ek hi certificate budget share karte hain** — Feb 2026 mein woh
> khatam ho gaya tha aur hazaron log certificate nahi le sake.
> `duckdns.org` Public Suffix List par hai, is liye **aap ke naam ka apna budget** hai.

---

### Option 3 — Asli domain (Rs 2,500 – 4,500/saal) ⭐ **Play Store se pehle lazmi**

Yeh **Play Store ke liye zaroori hai**, magar abhi nahi.

**Sab se sasta** `sawarisindh.pk` ka `.pk` domain **PKNIC** se:

| Cheez | Kharcha |
|---|---|
| `.pk` (PKNIC, 2 saal minimum) | ~Rs 5,000–8,000 |
| `.com` (Namecheap) | ~$10–12 / Rs 3,000–3,500 |
| `.app` (Namecheap) | ~$14 / Rs 4,000 (HTTPS lazmi, aap ke liye theek) |

**DNS set karna (3 minute, phone se):**

Registrar ki DNS settings mein aik record add karein:

```
Type   : A
Host   : api
Value  : 203.0.113.45      ← VPS IP
TTL    : Auto
```

Phir deploy:

```bash
DOMAIN=api.sawarisindh.pk bash deploy.sh
```

**Faida:** professional, Play Store ready, WhatsApp par acha lagta hai, permanent.
**Kis ke liye:** 100+ users, ya jab Play Store par jayein.

---

### Option 4 — abhi IP, baad mein domain (sab se aqalmand)

Yeh main recommend karta hoon:

```
Aaj      : Option 1 ya 2  →  Rs 0, kaam shuru
100 users: Option 3        →  domain khareedein
Play Store se pehle      →  domain LAZMI
```

**Kyun?** Kyunke domain badalne par **APK dobara build karni parti hai**
(LIVE_ORIGIN compile-time constant hai — jaan boojh kar, taake koi ghalti se
galat server se baat na kare).

To jab domain lein, us waqt:
1. `start.html` mein `LIVE_ORIGIN` badlein
2. `./gradlew assembleRelease -PapiOrigin=https://api.sawarisindh.pk`
3. Naya APK upload karein
4. Users ko update batayein

> **Beta mein yeh takleef nahi** — kyunke 60 log hain. 400 users ke baad har
> APK update mehnga hota hai, is liye domain pehle lein.

---

## Faisla

```
Abhi test karna hai (aap + 5 log)
  → Option 1 : IP certificate, Rs 0, 5 minute

Beta (60-100 users), free rehna hai
  → Option 2 : DuckDNS, Rs 0, 10 minute  ⭐

Serious launch / Play Store
  → Option 3 : asli domain, ~Rs 3,000/saal
```

---

## Play Store ki asal shart

Play Store **domain** nahi maangta. Yeh maangta hai:

| Shart | Domain chahiye? |
|---|---|
| Privacy policy **URL** | ✅ haan — koi bhi HTTPS URL chalega |
| Data safety form | ❌ nahi |
| Account deletion path | ❌ nahi (app mein hai) |

To technically **Play Store par bhi domain ke bagair ja sakte hain** (IP ya DuckDNS
URL se). Magar review mein `.duckdns.org` dekh kar sawal aa sakta hai, aur users
bhi bharosa nahi karte. **Isi liye Play Store se pehle domain lein.**

---

## Ek ahem baat — abhi ka URL

`start.html` mein abhi yeh likha hai:

```js
const LIVE_ORIGIN = "https://api.sawarisindh.pk";
```

Yeh **abhi kaam nahi karega** (domain nahi hai). Agar aap Option 1 ya 2 chunein,
to build se pehle yeh badalna hoga. Deploy ke baad script aap ko asli URL batayega —
wahi `LIVE_ORIGIN` mein daalein.

> Build khud rok dega agar dono match na karein. Yeh jaan boojh kar hai.
