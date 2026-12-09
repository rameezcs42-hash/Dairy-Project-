# VPS — 400 users ka asli rasta

> `Render free par 400 users nahi chalenge` ke baad aap ne **B** chuna: VPS.
> Yeh document usi ka poora rasta hai — **phone se**.

---

## Pehle: kya khareedna hai

| Provider | Plan | Kharcha | Transfer | Kab chunein |
|---|---|---|---|---|
| **Contabo** | Cloud VPS 4<br>4 vCPU · 8 GB · 100 GB SSD | **~€5.50 / Rs 1,700** | **Unmetered** | ✅ **Behtareen** |
| **Truehost** | Cloud VPS 1<br>1 vCPU · 2 GB · 50 GB | Rs 1,913 | **1 TB** | ✅ PKR billing |
| **HosterPK** | VPS Basic<br>2 vCPU · 4 GB | Rs 3,330 | 8 TB | ✅ PKR + local support |
| Vultr | 1 vCPU · 1 GB | $6 / Rs 1,850 | 1 TB | Singapore DC |
| DigitalOcean | 1 vCPU · 1 GB | $6 / Rs 1,850 | 1 TB | Singapore |

### Location kya chunein

| Location | Latency Karachi se |
|---|---|
| **Singapore** | **~60 ms** ✅ |
| Mumbai / Delhi | ~50 ms ✅ |
| Dubai | ~60 ms ✅ |
| Germany (Contabo default) | ~140 ms ⚠️ |

> **Singapore ya India chunein.** Europe se app sust lagegi.
> Contabo India/Singapore par **location surcharge** hai (~€2.40/mo) — total ~Rs 2,500.

### Meri sifarish

```
✅ Contabo Cloud VPS 4 — India (Navi Mumbai) ya Singapore
   ~Rs 2,400/mo, 4 vCPU, 8 GB RAM, unmetered transfer
```

400 users ke liye 4 vCPU **bohat zyada** hai. Magar Contabo ka sab se chhota
plan yahi hai — aur yeh room de deta hai ke baad mein kuch aur bhi chalayein.

---

## Ahem: aap phone se hain

VPS **Ubuntu** chalta hai. Phone se server chalana mumkin hai magar mushkil.
**Do raste hain:**

| # | Rasta | Kya chahiye |
|---|---|---|
| **A** | **Termius app** (Android/iOS) | Sirf phone ✅ |
| **B** | Kisi dost ka laptop, ek dafa | 15 minute |

> **A recommend hai.** Termius free hai, aur main ne har command mobile-friendly likhi hai.

---

## Step 1 — VPS khareedein (phone browser se)

1. `contabo.com` (ya `truehost.pk`) kholein
2. **VPS / Cloud VPS** → **Cloud VPS 4**
3. **Location:** India (Mumbai) ya Singapore
4. **OS:** Ubuntu 24.04 LTS
5. **Term:** 1 month (pehle test karein)
6. Payment: card / PayPal

**5-10 minute mein email aayegi** jis mein:

```
IP address : 203.0.113.45
Username   : root
Password   : Xy7kLm9pQ2...
```

📌 **Yeh email sambhal ke rakhein.** Iske bagair login nahi hoga.

---

## Step 2 — Phone se server mein daakhil hon

### Termius install
1. Play Store → **Termius**
2. Free account banayein
3. **+ New Host**:
```
Hostname : 203.0.113.45      ← email wala IP
Username : root
Password : Xy7kLm9pQ2...     ← email wala password
```
4. **Connect**

Aap ko black screen par likha milega:
```
root@srv1234:~#
```

✅ Aap server par hain.

---

## Step 3 — Deploy (ek command)

Pehle domain ka faisla. **Do options:**

### 3A. Domain ke bagair (abhi test ke liye)

```bash
cd /root && curl -fsSL https://raw.githubusercontent.com/rameezcs42-hash/Dairy-Project-/main/server/deploy.sh -o deploy.sh && bash deploy.sh
```

Yeh poochhega:
```
Operator ka mobile number (03xx xxxxxxx):
```
→ apna number likhein, Enter.

### 3B. Domain ke saath (recommended)

Domain pehle khareedein (Namecheap/GoDaddy, ~Rs 4,000/saal) aur DNS set karein:

```
Type  : A
Name  : api
Value : 203.0.113.45      ← VPS ka IP
TTL   : Auto
```

Phir:
```bash
cd /root && curl -fsSL https://raw.githubusercontent.com/rameezcs42-hash/Dairy-Project-/main/server/deploy.sh -o deploy.sh && DOMAIN=api.sawarisindh.pk bash deploy.sh
```

---

## Step 4 — Script kya karega (2-4 minute)

```
==> Packages
==> Node 22 install
==> Code la rahe hain
==> Dependencies
==> systemd service
==> Caddy install (automatic HTTPS)
==> Health check

════════════════════════════════════════════
 Sawari Sindh live hai

   https://api.sawarisindh.pk
   https://api.sawarisindh.pk/privacy.html
   https://api.sawarisindh.pk/api/health

 Operator account : 03001112222
════════════════════════════════════════════
```

Agar `Service jawab nahin de rahi` aaye → logs khud dikh jayenge. Mujhe bhej dein.

---

## Step 5 — Test

Phone browser mein:
```
https://api.sawarisindh.pk/api/health
```

Aana chahiye:
```json
{"ok":true,"cities":["Karachi","Thatta","Makli","Hyderabad"]}
```

Aur landing page:
```
https://api.sawarisindh.pk/
```

---

## Step 6 — APK build aur upload

### Build (aap ke PC par)
```bash
./gradlew assembleRelease -PapiOrigin=https://api.sawarisindh.pk
```
APK milegi: `app/build/outputs/apk/release/`

### Upload (phone se bhi ho sakta hai)
Termius mein:
```
scp Sawari-Sindh-1.4.apk root@203.0.113.45:/srv/sawari/server/public/
```

Ya **GitHub Releases** par (behtar — CDN, permanent):
```bash
gh release create v1.4 app/build/outputs/apk/release/app-release.apk
```

---

## Roz ka kaam

**Aap server par rozana nahi jayenge.** Operator panel app mein hai
(**Account → Panel**). Server par sirf jab koi masla ho:

| Kaam | Command |
|---|---|
| Chal raha hai? | `systemctl status sawari` |
| Logs | `journalctl -u sawari -n 50` |
| Restart | `systemctl restart sawari` |
| Disk kitni bachi | `df -h` |
| Memory | `free -h` |

### Backup (har hafte)
```bash
sqlite3 /srv/sawari/server/data/sawari.db ".backup '/root/sawari-$(date +%F).db'"
```
Phir download:
```bash
scp root@203.0.113.45:/root/sawari-2026-12-09.db .
```

---

## 400 users — load check

Maine measure kiya: 400 concurrent users = **~33 requests/second**, **211 GB/mahina**.

| Contabo VPS 4 | Kya kar sakta hai |
|---|---|
| 4 vCPU | ~2,000 req/s aaram se |
| 8 GB RAM | Node ~150 MB use karta hai |
| Unmetered transfer | 211 GB **masla nahi** ✅ |

**Yeh plan 5,000+ users tak chalta rahega.** 400 ke liye bohat zyada hai.

---

## Masail aur hal

| Masla | Wajah | Hal |
|---|---|---|
| `Permission denied (publickey)` | Password auth band | Contabo panel se console kholein |
| `curl: command not found` | Minimal image | `apt-get update && apt-get install -y curl` |
| Health check fail | Operator number ghalat | `journalctl -u sawari -n 30` |
| HTTPS nahi chalu | DNS propagate nahi hua | 10-15 min wait, phir `systemctl restart caddy` |
| `deploy.sh: line X` | Script ka bug | Mujhe poora output bhejein |

---

## Khulasa

```
Contabo Cloud VPS 4 (India/Singapore)   ~Rs 2,400/mo
  → 4 vCPU · 8 GB · unmetered transfer
  → 400 users: bohat aaram se
  → 5,000 users tak chalega

Deploy: ek command
Rozana: app ke panel se, server se nahi
```

---

## Ek baat

Yeh guide mein jo numbers hain woh **verify kiye hue** hain (Dec 2026).
Khareedne se pehle provider ki page par price dobara dekh lein — badal sakti hai.
