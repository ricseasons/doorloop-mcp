// Checks scripts/curl.mjs reads both forms of Chrome's "Copy as cURL". The copies are built with the
// same escaping Chrome DevTools uses (front_end/panels/network/NetworkLogView.ts), with fake values.
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseCurl, isCmdCurl } from "../scripts/curl.mjs";

function escapeWin(str) {
  return (
    '^"' +
    str
      .replace(/\\/g, "\\\\")
      .replace(/"/g, '\\"')
      .replace(/[^a-zA-Z0-9\s_\-:=+~'\/.',?;()*`]/g, "^$&")
      .replace(/%(?=[a-zA-Z0-9_])/g, "%^")
      .replace(/\r?\n/g, "^\n\n") +
    '^"'
  );
}
function escapePosix(str) {
  return /[\0-\x1F\x7F-\x9F!]|'/.test(str)
    ? "$'" + str.replace(/\\/g, "\\\\").replace(/'/g, "\\'").replace(/\n/g, "\\n").replace(/\r/g, "\\r").replace(/[\0-\x1F\x7F-\x9F!]/g, (c) => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0")) + "'"
    : "'" + str + "'";
}
function copy(platform, url, headers, cookie, eol = "\n") {
  const esc = platform === "win" ? escapeWin : escapePosix;
  const parts = ["curl " + esc(url).replace(/[[{}\]]/g, "\\$&")];
  for (const [k, v] of Object.entries(headers)) parts.push("-H " + esc(`${k}: ${v}`));
  if (cookie) parts.push("-b " + esc(cookie));
  parts.push("--compressed");
  return parts.join(platform === "win" ? ` ^${eol}  ` : ` \\${eol}  `);
}

const url = "https://acme.app.doorloop.com/api/properties?page_size=50&filter_text=a%20b&sort_by=name";
const headers = {
  accept: "application/json, text/plain, */*",
  authorization: "Bearer eyJhbGciOiJIUzI1NiJ9.eyJleHAiOjE3OTk5OTk5OTl9.c2ln-_x",
  "x-odd": `quote " back\\slash caret ^ pct %PATH% amp & pipe | lt < it's !`,
};
const cookie = "dl_session=abc%3D%3D; other=1";

for (const platform of ["win", "posix"]) {
  for (const eol of ["\n", "\r\n"]) {
    test(`${platform} copy with ${JSON.stringify(eol)} line ends`, () => {
      const text = copy(platform, url, headers, cookie, eol);
      assert.equal(isCmdCurl(text), platform === "win");
      const req = parseCurl(text);
      assert.equal(req.url, new URL(url).toString());
      assert.equal(req.method, "GET");
      assert.deepEqual(req.headers, { ...headers, cookie });
    });
  }
}

test("brackets in the URL survive Chrome's curl escaping", () => {
  const u = "https://acme.app.doorloop.com/api/units?filter[property]=1";
  for (const platform of ["win", "posix"]) assert.equal(parseCurl(copy(platform, u, {})).url, new URL(u).toString());
});

test("a body makes it a POST in both forms", () => {
  for (const platform of ["win", "posix"]) {
    const esc = platform === "win" ? escapeWin : escapePosix;
    assert.equal(parseCurl(`curl ${esc(url)} --data-raw ${esc('{"a":1}')}`).method, "POST");
  }
});
