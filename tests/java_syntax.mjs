// No JDK in this environment, so parse the Java sources with java-parser to at
// least prove they are syntactically valid. Catches unbalanced braces, bad
// lambdas, missing imports of syntax etc. Does NOT type-check.
import fs from "fs";
import path from "path";
import { parse } from "java-parser";

const dir = new URL("../app/src/main/java/pk/raahi/sindh/", import.meta.url).pathname;
const files = fs.readdirSync(dir).filter(f => f.endsWith(".java"));

let pass = 0, fail = 0;
for (const f of files) {
  const src = fs.readFileSync(path.join(dir, f), "utf8");
  try {
    parse(src);
    pass++; console.log("  ✅ " + f + " parses");
  } catch (e) {
    fail++;
    console.log("  ❌ " + f + ": " + e.message.split("\n")[0]);
  }
  // extra static checks that matter for this change
  if (f === "MainActivity.java") {
    const ok = {
      "registers OnBackInvokedCallback": src.includes("registerOnBackInvokedCallback"),
      "unregisters it in onDestroy": src.includes("unregisterOnBackInvokedCallback"),
      "keeps onBackPressed for API 26-32": src.includes("public void onBackPressed()"),
      "sets a WebChromeClient": src.includes("setWebChromeClient"),
      "forwards onActivityResult": src.includes("onActivityResult"),
      "imports android.content.Intent": src.includes("import android.content.Intent"),
    };
    for (const [k, v] of Object.entries(ok)) { v ? (pass++, console.log("  ✅ " + k)) : (fail++, console.log("  ❌ " + k)); }
  }
  if (f === "QrFileChooser.java") {
    const ok = {
      "overrides onShowFileChooser": src.includes("onShowFileChooser"),
      "only accepts images": src.includes('setType("image/*")'),
      "releases stale callbacks": src.includes("pending.onReceiveValue(null)"),
      "handles clip data (multi-select)": src.includes("getClipData"),
    };
    for (const [k, v] of Object.entries(ok)) { v ? (pass++, console.log("  ✅ " + k)) : (fail++, console.log("  ❌ " + k)); }
  }
}
console.log(`\nRESULT: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
