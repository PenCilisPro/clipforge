#!/usr/bin/env node
// Usage: node scripts/configure-ios.mjs /path/to/GoogleService-Info.plist
//
// Copies the iOS Firebase config into the Xcode project and registers its
// REVERSED_CLIENT_ID as a URL scheme (required by Google Sign-In).
import { copyFileSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const src = process.argv[2];
if (!src) {
  console.error("Usage: node scripts/configure-ios.mjs /path/to/GoogleService-Info.plist");
  process.exit(1);
}

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const appDir = join(root, "ios/App/App");
const xml = readFileSync(src, "utf8");

const read = (key) =>
  xml.match(new RegExp(`<key>${key}</key>\\s*<string>([^<]+)</string>`))?.[1];
const reversed = read("REVERSED_CLIENT_ID");
const bundleId = read("BUNDLE_ID");
if (!reversed) {
  console.error(
    "No REVERSED_CLIENT_ID in that file. Enable Google sign-in in the Firebase console, then download GoogleService-Info.plist again."
  );
  process.exit(1);
}
if (bundleId && bundleId !== "app.clipforge.ios") {
  console.warn(`Warning: plist BUNDLE_ID is ${bundleId}, the Xcode project uses app.clipforge.ios.`);
}

copyFileSync(src, join(appDir, "GoogleService-Info.plist"));

const infoPath = join(appDir, "Info.plist");
const info = readFileSync(infoPath, "utf8");
const patched = info.replace(
  /(<key>CFBundleURLSchemes<\/key>\s*<array>\s*<string>)[^<]*(<\/string>)/,
  `$1${reversed}$2`
);
writeFileSync(infoPath, patched);
console.log(`Configured: GoogleService-Info.plist copied, URL scheme ${reversed} registered.`);
