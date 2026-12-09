# Play Store se pehle: 100 users ka beta (drivers + passengers)

> Ye guide **is app ke asal flow** par base hai, general advice nahi.
> Voice notes bhi saath hain (`audio/voice-note-07..09`).

---

## Pehle: asal flow samajh lein

App mein **teen role** hain, aur har role ka account alag hota hai:

| Role | Kaun | Kya karta hai |
|---|---|---|
| **Passenger** | Musafir | Booking banata hai, driver ka offer chunta hai, PIN deta hai |
| **Driver** | Gaari wala | Register karta hai (approval chahiye), offers bhejta hai, PIN se ride shuru karta hai |
| **Operator** | Aap | Driver approve karta hai, top-up approve karta hai, fee + per-day rate set karta hai |

**Sign-in ka flow (yeh ahem hai):**
```
App kholo  →  "Live account kholein"
   ↓
Mobile browser khulta hai (app ke bahar)
   ↓
ChatGPT account se sign in
   ↓
Browser pair code dikhata hai (5 minute valid)
   ↓
App mein wapas → "Phone link karein" → code daalo
   ↓
Profile: naam + mobile number
```

⚠️ **Har user ka apna ChatGPT account chahiye.** Ek account = ek role. Driver aur passenger dono banne ke liye **do accounts** chahiye.

---

## Step 1: Launch se pehle — 4 hanfiya taiyari

### 1.1 APK ka link theek karein
App `Sawari-Sindh-1.2.apk` maangti hai (hardcoded):
```html
<a href="/Sawari-Sindh-1.2.apk" download>
```
Woh file server par **is hi naam se** honi chahiye, warna download link 404 dega.

### 1.2 Live backend chalu hai? (sab se pehle yeh)
```bash
curl -I https://raahi-sindh-intercity.rameezcs42.chatgpt.site/
```
Agar 200 nahi aata to **kuch bhi kaam nahi karega**. Ye domain third-party preview
hosting hai — 100 users se pehle apna domain lein (dekhein `COMMERCIAL_RELEASE_STEPS.md` Phase 2).

### 1.3 Ek test driver + test passenger account banayein
Khud test karein **do phones** par, poora flow:
booking → offer → confirm → PIN → complete.
Jab tak yeh apne haath se na chale, 100 logon ko na bhejein.

### 1.4 Operator (aap) pehle se sign in ho
Aap ka account **admin** hona chahiye. Driver approve **sirf** operator kar sakta hai.

---

## Step 2: 100 logon mein kese baantein

### 2.1 Sahi mix (100 ka)

| Group | Kitne | Kyun |
|---|---|---|
| **Drivers** | **15–20** | Gaari walay |
| **Passengers** | **75–80** | Asal sawari |
| Operator | 1 (aap) | Approvals |

⚠️ **Drivers 15 se kam nahi.** Agar 80 passengers hain aur sirf 5 drivers, to 75 logon
ko koi offer nahi milega aur woh **pehle din** app chhor denge.

### 2.2 Shuru mein 3–4 din "bhi=rahiyati" phase
Pehle din hi 80 bookings ki umeed na rakhein. Pehle 20-25 logon ko bhejein:

**Din 1–2:** 20 log (5 drivers, 15 passengers)
**Din 3–4:** Agar bookings ho rahi hain to baqi 80

Yeh **load test** bhi hai — pata chalega server 20 users afford karta hai ya nahi.

---

## Step 3: Link kaise share karein

### ❌ Galat tareeqa
WhatsApp group mein APK file **attach** karna.
- Play Protect "Unknown source" warning
- File expire/compress ho jati hai
- Update bhejna mushkil

### ✅ Sahi tareeqa — ek landing page

Aap ke paas website hai. Us par **ek page** banayein (URL: `sawarisindh.pk/join`):

```
┌────────────────────────────────┐
│   Sawari Sindh — Beta          │
│                                │
│   Karachi · Thatta · Makli      │
│   · Hyderabad                  │
│                                │
│   [ APK download karein ]      │
│                                │
│   1. APK install karein        │
│   2. Live account kholein      │
│   3. Pair code daalein         │
│                                │
│   [ WhatsApp par madad ]       │
└────────────────────────────────┘
```

Yeh **ek hi link** hai jo aap har group mein daal saktay hain:
`https://sawarisindh.pk/join`

### WhatsApp message ka draft

**Drivers ke liye:**
```
Assalam o alaikum!

Sawari Sindh beta shuru ho rahi hai — Karachi, Thatta,
Makli aur Hyderabad ke darmiyan gaari booking.

Driver ke tor par shamil hone ke liye:
1. Ye link kholein: sawarisindh.pk/join
2. APK install karein
3. "Live account kholein" → sign in
4. Pair code app mein daalein
5. Driver tab → gaari ka model + number plate bhejein
6. Approval ka intezar karein (aam tor par 1 ghanta)

Shuruati 30 din commission free hai.
Sawal ho to isi number par message karein.
```

**Passengers ke liye:**
```
Assalam o alaikum!

Ab Karachi se Thatta, Makli ya Hyderabad ki poori gaari
ghar baithe book karein.

1. sawarisindh.pk/join kholein
2. APK install karein
3. "Live account kholein" se sign in
4. Pair code app mein daalein
5. Safar book karein — drivers offers bhejenge
6. Jo offer pasand aaye, woh chunein

Koi advance payment nahi. Cash driver ko safar ke baad.
```

### Group mein kya na likhein
- ❌ "Download karo" — bina step likhe
- ❌ "Sirf 10 jagah baqi" — jab sach nahi
- ❌ Bina support number ke

---

## Step 4: Pehle 48 ghante — haath se sambhalna

Yeh **sab se ahem** hissa hai. 100 logon ke sath aap ko **roz** yeh dekhna hai:

### Roz subah (10 minute)
- [ ] Kitne naye sign-ups? (Console/analytics)
- [ ] Kitni bookings? Kitne offers?
- [ ] Koi booking **bina offer** ke atki hai? → us passenger ko call karein
- [ ] Koi driver **pending** hai? → 1 ghanta mein approve karein

### Roz shaam (10 minute)
- [ ] Kitni rides **complete** hui?
- [ ] Koi cancel? Kyun?
- [ ] Koi ne **crash** report kiya? → `CrashLogActivity` / logs

### Sab se bara khatra: khaali market
Agar passenger book kare aur **koi driver offer na bheje**, woh dobara app nahi kholega.

**Hal:** Pehle 2 hafte **aap khud** ensure karein ke har open booking par 15-20
minute mein koi offer jaye. Agar nahi, to driver ko phone karein:
> "Bhai, Thatta se ek booking khuli hai, dekh lo."

Yeh manual kaam hai, magar 100 users ke beta mein **lazmi** hai.

---

## Step 5: Feedback kaise lein

### Rasta
1. **WhatsApp group** beta users ka (max 50 members) — roz updates
2. **Google Form** — 5 sawal, beta ke baad
3. **Phone** — har hafte 5 logon se seedha baat

### Google Form ke sawal
```
1. App install karna aasan tha?        (1-5)
2. Booking karna samajh aaya?          (1-5)
3. Driver ka offer waqt par mila?      (Haan / Nahi / Der se)
4. Koi cheez crash hui?                (Haan / Nahi)
5. Aap kya theek karwana chahte hain?  (khula jawab)
```

---

## Step 6: Kab 100 se aage barhein

Yeh 4 shartein poori hon to Play Store jayein:

```
[ ] 100 logon mein se 60+ ne kam az kam 1 booking ki
[ ] 70%+ bookings complete hui (cancel kam)
[ ] Koi bara crash nahi (crash rate < 2%)
[ ] 10+ logon ne APNI MARZI se doosri booking ki (retention)
```

Agar yeh nahi hain, to 100 aur users add karne se sirf **bara leak** hoga.

---

## Kya cheezein aap ko khud karni hain (main nahi kar sakta)

| Kaam | Kyun |
|---|---|
| APK build karna | JDK/Android Studio aap ke PC par |
| APK link par upload karna | Aap ka server |
| Landing page host karna | Aap ka domain |
| WhatsApp groups | Aap ke contacts |
| Driver approve karna | Live operator panel |
| Users se baat karna | Aap ki team |

---

## Meri sifarish — tarteeb

```
Week 0   APK build + do phone par test + landing page
Week 1   20 users (5 drivers, 15 passengers) — haath se sambhalna
Week 2   Baqi 80 (10-15 drivers, 65-70 passengers)
Week 3   Feedback lein, 2-3 bugs fix karein
Week 4   Retention dekhein — 60/100 / 70% / <2% crash
         → Phir Play Store ki taraf barhein
```
