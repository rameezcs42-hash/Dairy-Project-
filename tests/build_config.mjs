// Static checks on the Gradle/manifest setup. Cannot run a real build here
// (no JDK, no network to Google/Maven), so this asserts the pins are coherent.
import fs from "fs";
const read = p => fs.readFileSync(new URL("../" + p, import.meta.url), "utf8");
let pass = 0, fail = 0;
const ok = (c, m) => { c ? (pass++, console.log("  ✅ " + m)) : (fail++, console.log("  ❌ " + m)); };
const num = v => v.split(".").map(Number);

const app = read("app/build.gradle");
const root = read("build.gradle");
const wrap = read("gradle/wrapper/gradle-wrapper.properties");
const manifest = read("app/src/main/AndroidManifest.xml");

const compileSdk = +app.match(/compileSdk\s+(\d+)/)[1];
const targetSdk = +app.match(/targetSdk\s+(\d+)/)[1];
const minSdk = +app.match(/minSdk\s+(\d+)/)[1];
const agp = root.match(/com\.android\.application'\s+version\s+'([\d.]+)'/)[1];
const gradle = wrap.match(/gradle-([\d.]+)-bin\.zip/)[1];

console.log("\n=== Version pins ===");
console.log(`  compileSdk=${compileSdk} targetSdk=${targetSdk} minSdk=${minSdk} AGP=${agp} Gradle=${gradle}`);

ok(compileSdk === 36, "compileSdk is 36");
ok(targetSdk === 36, "targetSdk is 36 (Play Store requirement since 31 Aug 2026)");
ok(targetSdk <= compileSdk, "targetSdk does not exceed compileSdk");

// AGP that supports API 36: >= 8.9.1
const [aM, am, ap] = num(agp);
const agpOk = aM > 8 || (aM === 8 && (am > 9 || (am === 9 && ap >= 1)));
ok(agpOk, `AGP ${agp} supports API 36 (needs >= 8.9.1)`);

// AGP 8.9/8.10 require Gradle >= 8.11.1
const gradleOk = num(gradle).reduce((acc, v, i) => acc !== 0 ? acc : v - [8, 11, 1][i], 0) >= 0;
ok(gradleOk, `Gradle ${gradle} satisfies AGP ${agp} (needs >= 8.11.1)`);

ok(wrap.includes("distributionSha256Sum=f397b287023acdba1e9f6fc5ea72d22dd63669d59ed4a289a29b1a76eee151c6"),
   "Gradle 8.11.1 checksum pinned (published value)");

console.log("\n=== Manifest ===");
ok(manifest.includes('android:label="Sawari Sindh"'), "app label set");
// targetSdk 36 -> onBackPressed is not dispatched on Android 16, so either the
// callback is registered in code or the manifest must opt out. We do it in code.
const main = read("app/src/main/java/pk/raahi/sindh/MainActivity.java");
const optedOut = /enableOnBackInvokedCallback\s*=\s*"false"/.test(manifest);
const usesNewApi = main.includes("registerOnBackInvokedCallback");
ok(optedOut || usesNewApi, "back navigation handled for API 36 (OnBackInvokedCallback or opt-out)");
ok(usesNewApi, "uses the supported API rather than the temporary opt-out");

console.log("\n=== WebView file chooser (QR upload) ===");
ok(main.includes("setWebChromeClient"), "WebChromeClient attached");
const chooser = read("app/src/main/java/pk/raahi/sindh/QrFileChooser.java");
ok(chooser.includes("onShowFileChooser"), "onShowFileChooser implemented");
ok(/data-qrfile/.test(read("app/src/main/assets/start.html")), "page has the QR file input it serves");

console.log("\n=== Signing ===");
ok(/signingConfigs\s*\{/.test(app), "release signingConfig block present");
ok(/if \(hasSigning\) signingConfig signingConfigs\.release/.test(app),
   "applied conditionally so a missing keystore does not break the build");
ok(read("keystore.properties.example").length > 0, "template committed for contributors");

console.log(`\nRESULT: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
