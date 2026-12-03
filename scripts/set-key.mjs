#!/usr/bin/env node
// Stores the DoorLoop API key in the OS keychain so it never sits in a file.
// We read the key ourselves (hidden) because macOS's own `security ... -w` prompt
// keeps only the first 128 characters, and DoorLoop keys are longer.
//   npm run set-key              asks for the key and saves it
//   npm run set-key -- --check   prints "saved" or "missing", never the key
//   npm run set-key -- --delete  removes the saved key
import readline from "node:readline";
import { deleteKey, hasKey, keychainSupported, saveKey } from "./keychain.mjs";

function readHidden(prompt) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    rl._writeToOutput = () => {};
    process.stdout.write(prompt);
    rl.question("", (answer) => {
      rl.close();
      process.stdout.write("\n");
      resolve(answer.trim());
    });
  });
}

if (!keychainSupported()) {
  console.error("No keychain helper for this platform. Use the Claude Desktop extension instead (npm run pack).");
  process.exit(1);
}

const arg = process.argv[2];
if (arg === "--check") {
  const saved = hasKey();
  console.log(saved ? "saved" : "missing");
  process.exit(0);
}
if (arg === "--delete") {
  console.log(deleteKey() ? "Removed the saved key." : "No saved key to remove.");
  process.exit(0);
}

if (!process.stdin.isTTY) {
  console.error("Run this yourself in a terminal window; the key is typed into a hidden prompt.");
  process.exit(1);
}

const pasted = await readHidden("Paste your DoorLoop API key (input is hidden): ");
// Tolerate a pasted "Authorization: Bearer ..." or "Bearer ..." around the key.
const key = pasted.replace(/^authorization:\s*/i, "").replace(/^bearer\s+/i, "").trim();
if (!key) {
  console.error("No key entered.");
  process.exit(1);
}
if (/^curl(\.exe)?\s/i.test(key) || /\s-H\s/.test(key)) {
  console.error(
    "That's a request copied from Chrome, not an API key. It belongs in `npm run web-login` instead (which reads it\n" +
      "from the clipboard). The API key comes from DoorLoop: Settings > API keys (\"Zapier & API Keys\").",
  );
  process.exit(1);
}

// Check it before saving. The token inside a request copied from Chrome looks like a key but DoorLoop's API
// refuses it (401), and it would otherwise only show up later as a failed connection check.
const check = await fetch("https://app.doorloop.com/api/users/me", {
  headers: { Authorization: `bearer ${key}`, Accept: "application/json" },
}).catch(() => undefined);
if (check && (check.status === 401 || check.status === 403)) {
  console.error(
    `DoorLoop refused that key (HTTP ${check.status}), so it wasn't saved.\n` +
      "  - Use an API key made in DoorLoop under Settings > API keys (\"Zapier & API Keys\"), copied in full.\n" +
      "  - A token taken from Chrome's developer tools (a copied request, cookie or Authorization header) is NOT an\n" +
      "    API key and is always refused here. That one is only for `npm run web-login`, which reads it itself.",
  );
  process.exit(1);
}
if (!check?.ok) console.log("Couldn't reach DoorLoop to check the key right now; saving it anyway.");

const status = saveKey(key);
if (status !== 0) process.exit(status);
console.log(`Saved (${key.length} characters). The server will read it from your keychain at startup.`);
