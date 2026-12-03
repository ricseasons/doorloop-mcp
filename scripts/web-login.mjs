#!/usr/bin/env node
// Saves your DoorLoop web login so the server can add units and properties, which DoorLoop refuses for
// API keys. You copy one of the web app's own requests from Chrome's DevTools ("Copy as cURL"); this
// script reads it from the clipboard, clears the clipboard, works out which headers and cookies DoorLoop
// actually needs, checks the login works outside the browser, and stores only those in the OS keychain.
// It never prints a header or cookie value, and never writes them to a file.
//   npm run web-login              reads the copied request and saves the login
//   npm run web-login -- --check   checks the saved login still works (prints no values)
//   npm run web-login -- --delete  removes the saved login
import { spawnSync } from "node:child_process";
import { createInterface } from "node:readline/promises";
import { WEB_LOGIN_ACCOUNT, deleteKey, hasKey, keychainSupported, readKey, saveKey } from "./keychain.mjs";
import { parseCurl } from "./curl.mjs";

// Headers a browser adds that never carry a login; dropped without testing.
const BROWSER_NOISE = /^(sec-|accept-encoding$|accept-language$|cache-control$|pragma$|priority$|referer$|origin$|dnt$|upgrade-insecure-requests$|if-none-match$|if-modified-since$|content-length$)/;
// Anti-forgery headers and cookies are kept even if a read-only check passes without them: DoorLoop could
// demand them only on the writes (creating units) that this login exists for.
const ALWAYS_KEEP = /csrf|xsrf/i;
const MAX_PROBES = 40;
let probes = 0;

if (!keychainSupported()) {
  console.error("No keychain helper for this platform.");
  process.exit(1);
}

const arg = process.argv[2];
if (arg === "--delete") {
  console.log(deleteKey(WEB_LOGIN_ACCOUNT) ? "Removed the saved web login." : "No saved web login to remove.");
  process.exit(0);
}
if (arg === "--check") {
  if (!hasKey(WEB_LOGIN_ACCOUNT)) {
    console.log("missing");
    process.exit(0);
  }
  const saved = JSON.parse(Buffer.from(readKey(WEB_LOGIN_ACCOUNT) ?? "", "base64").toString("utf8"));
  const status = await probe(saved.baseUrl.replace(/\/api$/, "") + saved.checkPath, saved.headers);
  console.log(status >= 200 && status < 300 ? "works" : `rejected (HTTP ${status}); run npm run web-login again`);
  if (saved.expiresAt) console.log(`Expires ${describeExpiry(saved.expiresAt)}.`);
  process.exit(0);
}

if (!process.stdin.isTTY) {
  console.error("Run this yourself in a terminal window.");
  process.exit(1);
}

console.log(`Copy one request from DoorLoop in your own Chrome (you stay signed in as usual):
  1. Open DoorLoop in Chrome and go to Properties.
  2. Open DevTools (Cmd+Option+I on a Mac, F12 on Windows) and pick the Network tab, then reload the page.
  3. Type "api" in the filter box. Pick any line in the list, such as "me" or "dictionary".
  4. Right-click it and choose Copy > Copy as cURL. On Windows either "Copy as cURL (cmd)" or
     "Copy as cURL (bash)" works.
Don't paste it anywhere. This script reads it from the clipboard and then clears the clipboard.`);
const rl = createInterface({ input: process.stdin, output: process.stdout });
await rl.question("\nPress Enter once you've copied it. ");
rl.close();

const copied = readClipboard();
clearClipboard();
const problem = describeWrongCopy(copied);
if (problem) {
  console.error(problem);
  process.exit(1);
}

let request;
try {
  request = parseCurl(copied);
} catch (err) {
  console.error(`Couldn't read the copied request: ${err.message}`);
  process.exit(1);
}
const copiedUrl = new URL(request.url);
if (!/(^|\.)app\.doorloop\.com$/.test(copiedUrl.hostname) || !copiedUrl.pathname.startsWith("/api/")) {
  console.error(
    `That request went to ${copiedUrl.host}${copiedUrl.pathname}, not DoorLoop's /api/. The line named "properties" is the\n` +
      'page itself; copy one of the lines below it instead, such as "me" or "dictionary".',
  );
  process.exit(1);
}
// Only the copied headers are used. Every check goes to this read-only "who am I" call on the same company
// address, never to the copied request itself, so copying a POST (which DoorLoop's Properties page uses to
// load its list) is fine and nothing is ever sent twice. Checked 2026-12-03: it answers 401 without a login.
const url = new URL("/api/auth/me", copiedUrl.origin);

const all = Object.fromEntries(Object.entries(request.headers).filter(([name]) => !BROWSER_NOISE.test(name)));
console.log(`\nChecking the login against ${url.host} (read-only: DoorLoop's "who am I" call)...`);

// Names only, never values: lets the person (or an agent helping them) see whether the copy carried a login.
const carried = Object.keys(all).filter((n) => n !== "accept");
console.log(`  The copied request carries: ${carried.join(", ") || "(no headers)"}`);
if (!all.authorization && !all.cookie) {
  console.error('That request carries no login (no Authorization header or cookies). Copy a line such as "me" or "dictionary", as in step 3.');
  process.exit(1);
}

const first = await probe(url, all);
if (!ok(first)) {
  console.error(`DoorLoop rejected even the full copied request (HTTP ${first || "no answer"}). Reload DoorLoop in Chrome, copy a fresh request and try again.`);
  process.exit(1);
}

// A request DoorLoop answers without any login can't tell which headers are the login: trimming would keep
// nothing, and the saved "login" would then get 401 when the server tries to add a unit.
if (ok(await probe(url, all.accept ? { accept: all.accept } : {}))) {
  console.error(
    `DoorLoop answered ${url.pathname} without any login, which it shouldn't. Nothing saved; tell whoever set this up.`,
  );
  process.exit(1);
}

// The earlier login attempt sent only the Authorization header; say plainly whether that is enough.
if (all.authorization) {
  const status = await probe(url, { authorization: all.authorization, ...(all.accept && { accept: all.accept }) });
  console.log(`  Authorization header alone: ${ok(status) ? "works" : `rejected (HTTP ${status})`}`);
}

// Drop each header (and then each cookie) that DoorLoop doesn't need, one at a time.
const needed = { ...all };
for (const name of Object.keys(all)) {
  if (name === "accept" || ALWAYS_KEEP.test(name) || probes >= MAX_PROBES) continue;
  const without = { ...needed };
  delete without[name];
  if (ok(await probe(url, without))) delete needed[name];
}
if (needed.cookie) {
  const cookies = splitCookies(needed.cookie);
  const keep = new Map(cookies);
  for (const [name] of cookies) {
    if (probes >= MAX_PROBES) break;
    if (ALWAYS_KEEP.test(name)) continue;
    const trial = new Map(keep);
    trial.delete(name);
    if (ok(await probe(url, { ...needed, cookie: joinCookies(trial) }))) keep.delete(name);
  }
  needed.cookie = joinCookies(keep);
  console.log(`  Cookies DoorLoop needs: ${[...keep.keys()].join(", ") || "(none)"}`);
}
console.log(`  Headers DoorLoop needs: ${Object.keys(needed).filter((n) => n !== "accept").join(", ")}`);
if (probes >= MAX_PROBES) console.log("  (Stopped trimming early to stay under DoorLoop's rate limit; kept the rest.)");

if (!ok(await probe(url, needed))) {
  console.error("The trimmed login didn't work on a final check. Nothing saved; try again.");
  process.exit(1);
}

const expiresAt = earliestExpiry(Object.values(needed));
const secret = Buffer.from(
  JSON.stringify({
    baseUrl: `${url.origin}/api`,
    checkPath: url.pathname + url.search,
    headers: needed,
    savedAt: new Date().toISOString(),
    ...(expiresAt && { expiresAt }),
  }),
).toString("base64");
const status = saveKey(secret, WEB_LOGIN_ACCOUNT, "DoorLoop web login");
if (status !== 0) process.exit(status);
console.log(`\nSaved your DoorLoop web login for ${url.host} to the keychain.`);
console.log(expiresAt ? `It expires ${describeExpiry(expiresAt)}.` : "DoorLoop didn't say when it expires; the server will tell you when it stops working.");
console.log("Run `npm run web-login` again whenever the server says the web login expired.");

async function probe(target, headers) {
  probes++;
  // Stay well under DoorLoop's ~50 requests a minute.
  await new Promise((r) => setTimeout(r, 1300));
  try {
    const res = await fetch(target, { headers, redirect: "manual" });
    await res.arrayBuffer();
    return res.status;
  } catch {
    return 0;
  }
}

function ok(status) {
  return status >= 200 && status < 300;
}

function splitCookies(header) {
  return header
    .split(/;\s*/)
    .filter(Boolean)
    .map((pair) => {
      const i = pair.indexOf("=");
      return i < 0 ? [pair, ""] : [pair.slice(0, i), pair.slice(i + 1)];
    });
}

function joinCookies(map) {
  return [...map].map(([k, v]) => `${k}=${v}`).join("; ");
}

// Finds JWTs in the kept values and returns the soonest `exp`, if any.
function earliestExpiry(values) {
  let soonest;
  for (const value of values) {
    for (const [token] of value.matchAll(/eyJ[\w-]+\.eyJ[\w-]+\.[\w-]*/g)) {
      try {
        const { exp } = JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString("utf8"));
        if (typeof exp === "number" && (soonest === undefined || exp < soonest)) soonest = exp;
      } catch {}
    }
  }
  return soonest === undefined ? undefined : new Date(soonest * 1000).toISOString();
}

function describeExpiry(iso) {
  const hours = (new Date(iso).getTime() - Date.now()) / 3_600_000;
  const when = new Date(iso).toLocaleString();
  if (hours < 0) return `on ${when} (already expired)`;
  return hours < 48 ? `on ${when} (in about ${Math.round(hours)} hours)` : `on ${when} (in about ${Math.round(hours / 24)} days)`;
}

// Says what went wrong when the clipboard holds something other than one copied cURL request.
function describeWrongCopy(text) {
  const t = (text ?? "").trim();
  const again = "Run npm run web-login again, then in Chrome's Network tab right-click a DoorLoop api request and choose Copy > Copy as cURL.";
  if (!t) return `The clipboard is empty. ${again}`;
  if (/^https?:\/\//i.test(t)) return `The clipboard holds a web address, not a copied request (a link or the page address carries no login). ${again}`;
  if (/Invoke-WebRequest|Invoke-RestMethod|New-Object\s+Microsoft\.PowerShell/i.test(t)) return `That was "Copy as PowerShell". ${again}`;
  if (/^(await\s+)?fetch\s*\(/.test(t)) return `That was "Copy as fetch". ${again}`;
  if (!/^curl(\.exe)?\s/i.test(t)) return `The clipboard doesn't hold a copied request. ${again}`;
  if ((t.match(/^curl(\.exe)?\s/gim) ?? []).length > 1) return `That was "Copy all as cURL", which copies every request. Copy just one: Copy > Copy as cURL. ${again}`;
  return undefined;
}

function readClipboard() {
  const cmd =
    process.platform === "darwin"
      ? ["pbpaste", []]
      : process.platform === "win32"
        ? ["powershell.exe", ["-NoProfile", "-Command", "Get-Clipboard -Raw"]]
        : process.env.WAYLAND_DISPLAY
          ? ["wl-paste", []]
          : ["xclip", ["-o", "-selection", "clipboard"]];
  const res = spawnSync(cmd[0], cmd[1], { encoding: "utf8", maxBuffer: 1 << 20 });
  return res.status === 0 ? res.stdout : undefined;
}

function clearClipboard() {
  const cmd =
    process.platform === "darwin"
      ? ["pbcopy", []]
      : process.platform === "win32"
        ? ["clip.exe", []]
        : process.env.WAYLAND_DISPLAY
          ? ["wl-copy", ["--clear"]]
          : ["xclip", ["-selection", "clipboard"]];
  spawnSync(cmd[0], cmd[1], { input: "", stdio: ["pipe", "ignore", "ignore"] });
}
