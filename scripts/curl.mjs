// Reads a request copied from Chrome DevTools with "Copy as cURL": URL, method and headers. Both forms
// Chrome offers on Windows work: "Copy as cURL (bash)" (the only form on a Mac) and "Copy as cURL (cmd)".
// Only what Chrome writes is supported; anything unexpected throws.

// Splits a bash command line into words: '...', $'...', "...", backslash escapes and line continuations.
function words(text) {
  const out = [];
  let word = null;
  let i = 0;
  const push = (s) => (word = (word ?? "") + s);
  while (i < text.length) {
    const c = text[i];
    if (c === "\\" && text[i + 1] === "\n") {
      i += 2;
    } else if (c === "\\" && text[i + 1] === "\r" && text[i + 2] === "\n") {
      i += 3;
    } else if (/\s/.test(c)) {
      if (word !== null) out.push(word);
      word = null;
      i++;
    } else if (c === "'") {
      const end = text.indexOf("'", i + 1);
      if (end < 0) throw new Error("unclosed quote");
      push(text.slice(i + 1, end));
      i = end + 1;
    } else if (c === "$" && text[i + 1] === "'") {
      i += 2;
      let s = "";
      while (i < text.length && text[i] !== "'") {
        if (text[i] === "\\") {
          const n = text[i + 1];
          const map = { n: "\n", t: "\t", r: "\r", "\\": "\\", "'": "'", '"': '"' };
          if (n === "u" || n === "x") {
            const len = n === "u" ? 4 : 2;
            s += String.fromCharCode(parseInt(text.slice(i + 2, i + 2 + len), 16));
            i += 2 + len;
          } else {
            s += map[n] ?? n;
            i += 2;
          }
        } else {
          s += text[i++];
        }
      }
      if (text[i] !== "'") throw new Error("unclosed quote");
      push(s);
      i++;
    } else if (c === '"') {
      i++;
      let s = "";
      while (i < text.length && text[i] !== '"') {
        if (text[i] === "\\" && /["\\$`]/.test(text[i + 1])) {
          s += text[i + 1];
          i += 2;
        } else {
          s += text[i++];
        }
      }
      if (text[i] !== '"') throw new Error("unclosed quote");
      push(s);
      i++;
    } else if (c === "\\") {
      push(text[i + 1] ?? "");
      i += 2;
    } else {
      push(c);
      i++;
    }
  }
  if (word !== null) out.push(word);
  return out;
}

const DATA_FLAGS = new Set(["-d", "--data", "--data-raw", "--data-binary", "--data-urlencode", "--json", "-F", "--form"]);
const VALUE_FLAGS = new Set(["-A", "--user-agent", "-e", "--referer", "-u", "--user"]);

// Splits a Windows cmd.exe command line the way Chrome's "Copy as cURL (cmd)" writes it: ^ escapes the
// next character (and ^ at a line end continues the line), then the C runtime's rules apply: "..." quotes,
// and backslashes before a quote halve (an odd count leaves a literal quote). Chrome also doubles every
// other backslash, which is undone too.
function cmdWords(text) {
  const line = text.replace(/\^\r?\n/g, " ").replace(/\^([\s\S])/g, "$1");
  const out = [];
  let word = null;
  let quoted = false;
  for (let i = 0; i < line.length; ) {
    const c = line[i];
    if (c === "\\") {
      let n = 0;
      while (line[i + n] === "\\") n++;
      if (line[i + n] === '"') {
        word = (word ?? "") + "\\".repeat(Math.floor(n / 2)) + (n % 2 ? '"' : "");
        i += n + (n % 2 ? 1 : 0);
      } else {
        // The C runtime would keep these as they are, but Chrome doubles every backslash, so undo that.
        word = (word ?? "") + "\\".repeat(Math.ceil(n / 2));
        i += n;
      }
    } else if (c === '"') {
      quoted = !quoted;
      word ??= "";
      i++;
    } else if (/\s/.test(c) && !quoted) {
      if (word !== null) out.push(word);
      word = null;
      i++;
    } else {
      word = (word ?? "") + c;
      i++;
    }
  }
  if (quoted) throw new Error("unclosed quote");
  if (word !== null) out.push(word);
  return out;
}

/** True for Chrome's "Copy as cURL (cmd)" form, which quotes with ^" and continues lines with ^. */
export function isCmdCurl(text) {
  return /\^"|\^\r?\n/.test(text);
}

/** Returns { url, method, headers } with lowercase header names; cookies from -b become a cookie header. */
export function parseCurl(text) {
  const argv = isCmdCurl(text) ? cmdWords(text.trim()) : words(text.trim());
  if (!/^curl(\.exe)?$/i.test(argv[0] ?? "")) throw new Error("not a curl command");
  let url;
  let method;
  let hasBody = false;
  const headers = {};
  for (let i = 1; i < argv.length; i++) {
    const a = argv[i];
    if (a === "-H" || a === "--header") {
      const h = argv[++i] ?? "";
      const colon = h.indexOf(":");
      if (colon < 1) continue;
      headers[h.slice(0, colon).trim().toLowerCase()] = h.slice(colon + 1).trim();
    } else if (a === "-b" || a === "--cookie") {
      headers.cookie = argv[++i] ?? "";
    } else if (a === "-X" || a === "--request") {
      method = (argv[++i] ?? "").toUpperCase();
    } else if (DATA_FLAGS.has(a)) {
      hasBody = true;
      i++;
    } else if (a === "--url") {
      url = argv[++i];
    } else if (VALUE_FLAGS.has(a)) {
      i++;
    } else if (!a.startsWith("-") && !url) {
      url = a;
    }
  }
  if (!url) throw new Error("no URL");
  // Chrome backslash-escapes [ ] { } in the URL so curl doesn't treat them as a pattern.
  url = url.replace(/\\([[\]{}])/g, "$1");
  return { url: new URL(url).toString(), method: method ?? (hasBody ? "POST" : "GET"), headers };
}
