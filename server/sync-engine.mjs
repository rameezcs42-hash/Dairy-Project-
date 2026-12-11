#!/usr/bin/env node
// Builds server/lib/engine.js from app/src/main/assets/start.html.
//
// The booking engine (validation, money, commission, trip lifecycle) lives in
// the page so the app can run it on-device in practice mode. The server must
// run the *same* rules, not a reimplementation that drifts. This script copies
// the engine block verbatim and appends ESM exports.
//
// Run it after any change to the engine: npm run sync-engine
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const page = join(here, "..", "app", "src", "main", "assets", "start.html");
const out = join(here, "lib", "engine.js");

const source = readFileSync(page, "utf8").split("\n");
const startAt = source.findIndex((l) => l.startsWith("const CITIES = ["));
const endAt = source.findIndex((l) =>
  l.startsWith("// IndexedDB can be unavailable on file://")
);
if (startAt < 0 || endAt < 0 || endAt <= startAt) {
  console.error("Engine markers not found in start.html - has the page been restructured?");
  process.exit(1);
}

const body = source.slice(startAt, endAt).join("\n").replace(/\s+$/, "");
if (!body.includes("async function dashboard(") || !body.includes("async function change(")) {
  console.error("Extracted block does not contain dashboard() and change().");
  process.exit(1);
}

const names = [
  "CITIES", "SLOT", "HOUR", "DAY", "RUPEE", "DEFAULT_SETTINGS", "LEGACY_MAKLI",
  "PilotError", "Race", "settingsOf", "cityName", "tripCities", "requireThat",
  "label", "money", "moneyFee", "phoneNumber", "normaliseQr", "item",
  "profileEntry", "walletEntry", "tripEntry", "emptyWallet", "payModeOf",
  "planActive", "planLeft", "feeFor", "openNow", "cleanTrip",
  "dashboard", "change", "offersFor", "earnings", "earningsReport", "receiptBody", "receiptEntry", "receiptFor", "driverStateOf", "isSuspended",
  "licenceValid", "requireLicence", "driverDoc", "driverPublic", "digitsOnly", "readExpiry",
];
for (const n of names) {
  if (!new RegExp(`(function|class|const) ${n}\\b`).test(body)) {
    console.error(`Missing engine symbol: ${n}`);
    process.exit(1);
  }
}

const header = `// GENERATED FILE - do not edit.
// Source: app/src/main/assets/start.html (engine block)
// Regenerate: npm run sync-engine
//
// This is the same code the Android app runs in practice mode, so a booking
// validated on a phone is validated identically here.

`;
writeFileSync(out, header + body + `\n\nexport {\n  ${names.join(", ")}\n};\n`);
console.log(`engine.js written (${body.split("\n").length} lines)`);
