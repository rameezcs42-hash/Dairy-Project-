// Signing setup checks. No JDK/gradle here, so these are static assertions on
// the build files plus a real leak check on what git would commit.
import fs from "fs";
import { execSync } from "child_process";
const read = p => fs.readFileSync(new URL("../" + p, import.meta.url), "utf8");
let pass = 0, fail = 0;
const ok = (c, m) => { c ? (pass++, console.log("  ✅ " + m)) : (fail++, console.log("  ❌ " + m)); };

const app = read("app/build.gradle");
const proguard = read("proguard-rules.pro");
const example = read("keystore.properties.example");
const gitignore = read(".gitignore");

console.log("\n=== Secrets never leave the machine ===");
ok(/^keystore\.properties$/m.test(gitignore), "keystore.properties is git-ignored");
ok(/^\*\.jks$/m.test(gitignore), "*.jks is git-ignored");
ok(/^\*\.keystore$/m.test(gitignore), "*.keystore is git-ignored");
ok(!/CHANGE_ME/.test(app), "no placeholder password hard-coded in build.gradle");
ok(!/(storePassword|keyPassword)\s*['"][^'"]+['"]/.test(app.replace(/keystoreProps\['[^']+'\]/g, "")),
   "build.gradle reads passwords from the properties file, not literals");

console.log("\n=== Build stays usable without the keystore ===");
ok(app.includes("keystorePropsFile.exists()"), "signing block guarded by file existence");
ok(app.includes("if (hasSigning) signingConfig signingConfigs.release"),
   "release signing only applied when configured");
ok(/if \(wantsRelease && !hasSigning\)/.test(app),
   "release build fails loudly instead of emitting an unsigned artefact");
ok(app.includes("GradleException"), "failure is a clear GradleException with instructions");

console.log("\n=== That failure must not break debug builds ===");
const graphBlock = app.slice(app.indexOf("gradle.taskGraph.whenReady"));
ok(/it\.name\.toLowerCase\(\)\.contains\('release'\)/.test(graphBlock),
   "gating only triggers for release tasks");
ok(!/assembleDebug|bundleDebug/.test(graphBlock), "debug tasks are not gated");

console.log("\n=== Packaging ===");
ok(setSafe(/minifyEnabled true/, app), "R8 minification enabled for release");
ok(/shrinkResources true/.test(app), "resource shrinking enabled");
ok(/proguard-android-optimize\.txt/.test(app), "uses the optimised default rules");
ok(!/applicationIdSuffix/.test(app),
   "no applicationIdSuffix (kept applicationId stable for WebView origin + existing installs)");

console.log("\n=== R8 keep rules ===");
for (const cls of ["MainActivity", "RideClient", "QrFileChooser"]) {
  ok(new RegExp(`-keep class pk\\.raahi\\.sindh\\.${cls}`).test(proguard), `${cls} kept (manifest instantiation)`);
}
ok(/-keepclassmembers class \* extends android\.webkit\.WebViewClient/.test(proguard), "WebViewClient members kept");
ok(/-keepclassmembers class \* extends android\.webkit\.WebChromeClient/.test(proguard), "WebChromeClient members kept");
ok(/LineNumberTable/.test(proguard), "line numbers kept for crash reports");

console.log("\n=== Example file is a template only ===");
ok(/CHANGE_ME/.test(example), "example file contains obvious placeholders");
ok(example.includes("keytool -genkeypair"), "example documents how to create the keystore");
ok(example.includes("BACK THIS FILE UP") || example.includes("BACK UP"), "example warns about backing up");

console.log("\n=== Nothing secret is staged in git ===");
let staged = "";
try { staged = execSync("git ls-files --cached", { cwd: new URL("..", import.meta.url).pathname, encoding: "utf8" }); }
catch { staged = ""; }
for (const bad of ["keystore.properties", ".jks", ".keystore"]) {
  const hit = staged.split("\n").filter(f => f && f !== "keystore.properties.example" && f.includes(bad));
  ok(hit.length === 0, `no ${bad} tracked${hit.length ? " (found: " + hit.join(", ") + ")" : ""}`);
}

function setSafe(re, s) { return re.test(s); }

console.log(`\nRESULT: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
