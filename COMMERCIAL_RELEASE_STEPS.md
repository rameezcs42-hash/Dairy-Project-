# Commercial Release — Kya Baqi Hai

> Ye document aap ke **is repo ki asal halat** par base hai, general advice nahi.
> Har item ke saath bataya gaya hai ke woh **blocking** hai ya **recommended**.

---

## Phase 0 — Blocking issues (in ke bagair Play Store reject karega)

### B1. targetSdk 34 se 36 chahiye (hard blocker)

Abhi:
```gradle
compileSdk 35
minSdk 26
targetSdk 34      // masla yahan hai
versionCode 3
```

Kyun blocker hai: Google Play ne **31 August 2026** se nayi apps aur updates ke liye
**API 36 (Android 16)** lana zaroori kar diya hai. Woh deadline **guzar chuki hai**.
Aaj upload karne par Console seedha "target API level" error dega, review se pehle hi.

Kya karna hai:
1. Android Studio ka latest version install karein (Narwhal ya us se naya)
2. `app/build.gradle` mein `compileSdk 36` aur `targetSdk 36`
3. Root `build.gradle` mein **AGP 8.9+** chahiye. Abhi 8.7.3 hai
4. `gradle/wrapper/gradle-wrapper.properties` mein Gradle 8.11+ (AGP 8.9 ki requirement)

### B1b. API 36 ki wajah se back button toot jayega

Aap ka code:
```java
@Override public void onBackPressed() {
    if (web.canGoBack()) web.goBack();
    else super.onBackPressed();
}
```

Masla: API 36 par Android 16 devices mein **onBackPressed() call hi nahi hota**.
Predictive back default on ho jata hai. Matlab user back dabaye to WebView ka
history navigation kaam karna band ho jayega.

Hal (2 options):
- **Fast fix:** `<application android:enableOnBackInvokedCallback="false">` temporary opt-out
- **Proper fix:** `OnBackInvokedDispatcher` + `OnBackInvokedCallback` (API 33+)

### B2. Release signing config - CODE TAYYAR HAI, aap ko keystore banana hai

Ab `app/build.gradle` `keystore.properties` (git-ignored) se signing padhta hai.
Aap ko sirf 3 kaam karne hain:

```bash
# 1. Keystore banayein (ek dafa, phir kabhi na)
keytool -genkeypair -v -keystore sawari-release.jks -alias sawari \
  -keyalg RSA -keysize 4096 -validity 10000

# 2. Template copy karein aur asal password likhein
cp keystore.properties.example keystore.properties

# 3. Release build
./gradlew bundleRelease
```

Agar `keystore.properties` na ho to release build saaf error de kar ruk jayegi
(unsigned artefact nahi banega), aur `assembleDebug` bina kisi masle ke chalti rahegi.

---

<details><summary>Purana masla (reference)</summary>

B2. Release signing config nahi hai (hard blocker)

```bash
$ grep -ri 'signingConfig' app/build.gradle
# khali - koi output nahi
```

Abhi jo bhi APK banti hai woh **debug key** se sign hoti hai. Play Store debug-signed
APK accept nahi karta.

Kya karna hai:

```bash
# 1. Keystore banayein (ek dafa, phir kabhi na banayein)
keytool -genkeypair -v -keystore sawari-release.jks -alias sawari \
  -keyalg RSA -keysize 4096 -validity 10000
```

```gradle
// 2. app/build.gradle mein
android {
    signingConfigs {
        release {
            storeFile file("../sawari-release.jks")
            storePassword System.getenv("SAWARI_STORE_PASS")
            keyAlias "sawari"
            keyPassword System.getenv("SAWARI_KEY_PASS")
        }
    }
    buildTypes {
        release {
            signingConfig signingConfigs.release
            minifyEnabled true
            shrinkResources true
            proguardFiles getDefaultProguardFile('proguard-android-optimize.txt'), 'proguard-rules.pro'
        }
    }
}
```

**SAB SE ZAROORI:** `sawari-release.jks` aur us ka password **teen jagah** backup karein
(Google Drive + laptop + USB). Agar yeh kho gayi to aap **kabhi** app update nahi kar sakenge.
Play Store nayi app samajh kar accept nahi karega. Yeh woh ghalti hai jis ki wajah se
developers app dobara zero se banate hain.

</details>

### B3. Launcher icon adhoora hai (Play Store reject)

Ab kya hai: sirf ek file - `app/src/main/res/drawable-nodpi/raahi.png` - 192x192 px.

Kya chahiye:

| Cheez | Size | Kyun |
|---|---|---|
| Play Store icon | 512x512 PNG | Console upload ke liye zaroori |
| Adaptive icon | mipmap-anydpi-v26/ic_launcher.xml | Android 8+ (minSdk 26) |
| Density icons | mipmap-mdpi/hdpi/xhdpi/xxhdpi/xxxhdpi | Har screen par sharp |

Abhi jo 192x192 image hai woh nodpi mein hai - bari screens par blurry dikhegi, aur
Android 8+ par adaptive icon na hone se icon ke gird safed dabba aa sakta hai.

Sab se aasan: Android Studio -> `res` par right click -> **New -> Image Asset** ->
apni 512x512 PNG dein -> baqi Android Studio khud generate kar dega.

### B4. QR file upload kaam nahi karega (meri ghalti - main theek kar doonga)

Main ne admin panel mein `<input type="file">` add kiya, magar WebView mein file picker
ka support Java side par add nahi kiya:

```bash
$ grep -c 'onShowFileChooser' app/src/main/java/pk/raahi/sindh/*.java
MainActivity.java:0   RideClient.java:0      # chahiye tha
```

Asar: Admin jab "QR image chunein" dabayega to **kuch nahi hoga**. Koi file picker
nahi khulega. (Base64 paste wala rasta chalega, magar file upload nahi.)

Fix: `WebChromeClient` mein `onShowFileChooser()` + `startActivityForResult()` +
`onActivityResult()`. ~40 lines Java. Bata dein, main abhi kar deta hoon.

---

## Phase 1 - Play Store policy (in ke bagair listing live nahi hogi)

### P1. Privacy Policy - lazmi
Aap ki app **phone numbers**, **naam**, aur **payment references** collect karti hai.
Play Console ek **public URL** maangta hai. Github Pages par free host kar sakte hain.

### P2. Data Safety form
Console mein declare karna hoga: kya collect hota hai, kahan jata hai, encrypt hota hai
ya nahi, user delete kar sakta hai ya nahi.

### P3. Account deletion ka rasta
Agar account ban sakta hai to **in-app** aur **web** dono se delete hona chahiye.
Abhi app mein account delete karne ka koi button **nahi** hai.

### P4. Play Console account
- **$25** one-time fee (credit card chahiye)
- Individual ya Organization - Organization ke liye **DUNS number** chahiye
- Pakistan se individual account aasan hai

---

## Phase 2 - Backend (production ke liye)

Ab kya hai:
```js
const LIVE_ORIGIN = "https://raahi-sindh-intercity.rameezcs42.chatgpt.site";
```

**Masla:** Ye domain third-party preview hosting hai. Agar woh service band ho jaye to
**poori app band** ho jayegi, kyunke live bookings, wallet, approvals sab wahan hain.
Practice mode chalega magar koi real booking nahi hogi.

Kya karna hai:
1. Apna domain lein (e.g. `sawarisindh.pk`)
2. Server us par host karein (VPS / Railway / Fly.io)
3. `LIVE_ORIGIN` update karein - **do jagah**: `start.html` aur `RideClient.java`
4. HTTPS lazmi (app `usesCleartextTraffic="false"` use karti hai - theek hai)
5. Backup - user data daily backup ho

Main is sandbox se backend reach nahi kar saka (`status=000`). Aap khud check karein:
```bash
curl -I https://raahi-sindh-intercity.rameezcs42.chatgpt.site/
```

---

## Phase 3 - Build karna (step by step)

### 3.1 Computer par tools install karein
```
1. JDK 17                  -> adoptium.net
2. Android Studio (latest) -> developer.android.com/studio
3. SDK Platform 36         -> SDK Manager -> Android 16 (API 36)
4. Build Tools 35+         -> SDK Manager -> SDK Tools
```

### 3.2 Project kholein
```
File -> Open -> SawariSindh folder chunein -> Trust
"Gradle sync" khatam hone tak intezar karein (pehli baar 5-10 min)
```

### 3.3 Pehle debug APK banayein (test ke liye)
```bash
./gradlew assembleDebug
# Output: app/build/outputs/apk/debug/app-debug.apk
```

### 3.4 Phone par chala kar dekhein
```bash
adb install -r app/build/outputs/apk/debug/app-debug.apk
```

Ye 15 cheezein test karein:

| # | Test | Kya dekhna hai |
|---|---|---|
| 1 | App khulti hai? | Splash -> welcome screen |
| 2 | Practice mode khulta hai? | Persona dropdown aata hai |
| 3 | Booking ho rahi hai? | Form submit -> "Request bhej di gayi" |
| 4 | Driver offer bhej sakta hai? | Wallet fee check pass |
| 5 | PIN se ride shuru hoti hai? | Galat PIN -> error; sahi PIN -> underway |
| 6 | **Back button** | Har screen par sahi chale (API 36 bug!) |
| 7 | Keyboard | Input fields keyboard ke neeche na jayein |
| 8 | Screen rotate | State na khoye |
| 9 | **QR upload** | File picker khule (B4 fix ke baad) |
| 10 | QR base64 paste | Image render ho |
| 11 | Per-day plan kharidna | 24h countdown chale |
| 12 | Plan expire | Wallet card laal ho jaye |
| 13 | Live account | Internet se sign-in chale |
| 14 | Slow internet | Crash na ho, retry kaam kare |
| 15 | Wapas app kholna | Data mehfooz ho |

### 3.5 Release bundle banayein
```bash
./gradlew bundleRelease
# Output: app/build/outputs/bundle/release/app-release.aab
```

Kyun `.aab` aur `.apk` nahi? Play Store ab **Android App Bundle** hi leta hai.
APK Play Store ke liye nahi - direct install ke liye rakh lein.

### 3.6 Signature verify karein
```bash
# Windows
"%ANDROID_HOME%\build-tools\35.0.0\apksigner.bat" verify --print-certs app-release.apk

# Linux/Mac
$ANDROID_HOME/build-tools/35.0.0/apksigner verify --print-certs app-release.apk
```

---

## Phase 4 - Play Store par upload

```
1. play.google.com/console -> Create app
2. App name: Sawari Sindh
3. Category: Maps & Navigation ya Travel & Local
4. Free / Paid -> Free chunein (wallet in-app hai)
5. Internal testing -> app-release.aab upload
6. 10-15 logon ko test link bhejein, 14 din wait   <- nayi apps ke liye
7. Production -> Store listing bharein
8. Review ke liye submit
```

Store listing ke liye chahiye:
- **App icon** 512x512
- **Feature graphic** 1024x500
- **Screenshots** - minimum 2 (phone), 1080x1920 ya 1080x2400
- **Short description** (80 chars)
- **Full description** (4000 chars)
- **Privacy Policy URL**

Screenshots idea: Booking form, Driver offer, Wallet + QR, Per-day plan, Operator panel

---

## Meri sifarish - Tarteeb (priority)

```
Week 1:  B1 + B1b (targetSdk 36 + back button)   <- iske bagair kuch nahi hoga
         B4 (QR file picker)                      <- main kar doonga, chhota hai
         B3 (icon)                                <- Android Studio se 10 min

Week 2:  B2 (keystore + signing)  <- PHIR BACKUP
         Phase 3.3-3.4 (debug build, phone par 15 tests)

Week 3:  P1-P4 (privacy policy, Data Safety, Console account)
         Phase 2 (apna domain + server)

Week 4:  Phase 3.5-3.6 (release build, verify)
         Phase 4 (upload, internal testing)
```

---

## Ek lambi baat - Play Store lazmi nahi hai

Agar **jaldi launch** karna hai, do raste hain:

| | Play Store | Direct APK |
|---|---|---|
| Time | 2-4 hafte (review + 14 din testing) | **Aaj** |
| Cost | $25 | Free |
| Trust | Users bharosa karte hain | "Unknown source" warning |
| Updates | Automatic | User ko naya APK dena paray ga |
| Policy | targetSdk, privacy, Data Safety | Kuch nahi |

Mashwara: Pehle **direct APK** 20-30 drivers/passengers par test karein (website se download).
Jab 50+ real users ho jayein aur koi bara bug na aaye, phir Play Store par jayein.
Is se aap 2-4 hafte bachayenge aur asli feedback jaldi milega.

---

## Checklist (print kar lein)

```
[ ] targetSdk 36 + compileSdk 36
[ ] AGP 8.9+ / Gradle 8.11+
[ ] Back button API 36 fix
[ ] Keystore banaya + 3 jagah backup
[ ] signingConfigs.release
[ ] minifyEnabled + proguard-rules.pro
[ ] Adaptive icon + 512x512 Play icon
[ ] QR file picker (onShowFileChooser)
[ ] Apna domain + LIVE_ORIGIN update (2 files)
[ ] Privacy Policy URL
[ ] Account delete feature
[ ] Debug APK -> 15 tests on real phone
[ ] bundleRelease + apksigner verify
[ ] Play Console account ($25)
[ ] Internal testing (14 din)
[ ] Store listing (icon, graphic, screenshots, description)
[ ] Production submit
```
