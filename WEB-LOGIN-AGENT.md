# Helping the user save their DoorLoop web login (for AI agents)

You're an agent (Claude Code, Claude Desktop or similar) using this DoorLoop MCP server. A few DoorLoop
actions only work through the DoorLoop web app, not with the API key: today that's **adding units**
(`create_unit`) and **adding a property with its units** (`create_property_with_units`). DoorLoop answers
those with `405 Access Denied` for an API key. If you find another call like that, see "Calls that only work through
Chrome" in [AGENTS.md](AGENTS.md).

The server can still make those calls without Chrome if the user has saved a **web login**: a copy of the
sign-in DoorLoop's web app uses, stored in the computer's keychain by `npm run web-login`. This page tells
you how to check for it and how to walk the user through saving or renewing it, either on its own or as
the last step of setup ([INSTALL-AGENT.md](INSTALL-AGENT.md) sends you here).

The user may not be technical. Use plain words, give one step at a time, and wait for them to say "done"
before the next one.

## Rules

- **Never handle the login yourself.** Don't ask for a token, cookie, header or the copied "cURL" text, and
  don't accept one pasted into the chat. If the user pastes one, don't repeat it, don't use it, and tell
  them to run `npm run web-login` instead. Suggest they sign out of DoorLoop in Chrome and back in, which
  ends that copy of the login.
- **Don't read the clipboard** while the user is doing these steps, even if you have a clipboard tool. The
  script reads it itself and then clears it.
- **Don't run `npm run web-login` for the user.** It needs their own terminal window (it refuses to run
  without one) and their own Chrome. You can run `npm run web-login -- --check` yourself: it prints only
  `works`, `missing` or `rejected`, plus the expiry date.
- **Don't sign in to DoorLoop for the user,** and don't use an automated browser to fetch the login. An
  older `npm run login` that did that failed: Google blocks automated browsers. Don't suggest it.
- **Don't pull the login out of Chrome with Claude in Chrome.** Use it only to open and reload pages (step
  3A). Don't read cookies, storage or request headers with it, and don't work around the extension when it
  blocks something (it hides DoorLoop's session storage on purpose). Checked 2026-12-03: the login isn't in
  any cookie or storage the extension can read, and a request made from the page without the app's own
  login header gets `401`, so there's nothing to gain anyway.
- **The API key is separate.** It's saved by `npm run set-key` (see [INSTALL-AGENT.md](INSTALL-AGENT.md))
  and never expires. The web login does not replace it and is only needed for units and properties.
- Saving the web login creates nothing in DoorLoop. Creating units still needs the user's OK first (the
  tools return a preview unless `confirm` is true).

## 1. Check whether a login is saved

Call the `web_login_status` tool. It never returns the login itself.

- `saved: true` and `expired` not `true`: you're set. Use `create_unit` or `create_property_with_units`.
  If `expiresAt` is within a few days, mention it once: "Your DoorLoop web login runs out on <date>. When
  it does, I'll ask you to renew it; it takes about two minutes."
- `saved: false`, or `expired: true`: go to step 2.
- If the MCP tools aren't available but you have a terminal in the doorloop-mcp folder, run
  `npm run web-login -- --check` instead.

A tool call can also fail with "DoorLoop refused the saved web login ... it has probably expired" or "No
DoorLoop web login saved". Nothing was created in that case. Go to step 2, then retry the same call.

The login lasts about 30 days. DoorLoop can also end it early, for example when the user signs out of
DoorLoop in Chrome, so a login that isn't past its date can still be refused.

## 2. Ask first

Explain why, and give them the choice. For example:

> "Adding units needs a one-time sign-in copy from DoorLoop in your Chrome, because DoorLoop's API key
> isn't allowed to do it. It takes about two minutes and lasts about a month. Want to do it now? If not, I
> can add the units by filling in DoorLoop's forms in Chrome instead (that needs the Claude in Chrome
> extension)."

If they'd rather use the forms, follow the [`doorloop-web-forms` skill](skills/doorloop-web-forms/SKILL.md).

## 3. Walk them through it

Use **3A** if you have the Claude in Chrome tools (`mcp__claude-in-chrome__*`, loaded or through tool
search) and they reach the user's Chrome. You do the page work; the user only opens the developer tools,
copies one line and presses Enter. Otherwise use **3B**.

Not every session gets the Chrome tools, even with the extension installed and connected. On Rico's Mac,
Remote Control sessions got none (2026-10-26). A local `claude --chrome` session, the Claude desktop app
with the extension connected, and a cloud session linked to the user's browser do. If you don't have them,
don't spend long on it: say in one line that you can't drive their Chrome from here, and use 3B.

Ask whether they're on a Mac or Windows if you don't know, and only show the steps for theirs. Send the
steps one or two at a time.

### 3A. With Claude in Chrome (preferred)

1. **Start the script.** Give steps 1 and 2 of 3B (open a terminal in the doorloop-mcp folder, run
   `npm run web-login`, leave it open).
2. **Open DoorLoop yourself.** If `web_login_status` gave a `host`, open
   `https://<host>/properties` in a new tab of their Chrome; otherwise open `https://app.doorloop.com`.
   Read the page text (not a screenshot) to check where it landed:
   - A sign-in page: ask them to sign in in that tab the way they normally do, and wait for "done". Never
     type their email or password.
   - DoorLoop sends people to their company's address (like `<company>.app.doorloop.com`). If that's not
     the `host` from `web_login_status` and they have more than one DoorLoop company, ask which one this
     login is for and open that one.
   - Then go to the **Properties** page in that tab if you aren't there yet.
3. **Ask them to open the developer tools in that tab.** "In the Chrome tab I just opened (DoorLoop,
   Properties), press **Cmd+Option+I** (Mac) or **F12** (Windows) and click **Network** at the top of the
   panel that opens. Tell me when it's open." The extension can't open this panel for them.
4. **Reload the page yourself** (navigate the tab to the same address) so the requests show up in the
   panel.
5. **Ask them to copy one line.** "In the **Filter** box at the top of that panel, type `api`, then
   right-click the line named `me` (or `dictionary`; any line in the list works) and choose **Copy**, then **Copy as cURL** (on
   Windows either **Copy as cURL (cmd)** or **(bash)** works). Don't paste it anywhere, not even here. Then go back to the terminal
   and press **Enter**, and tell me what it says."
6. When they say it's saved, close the tab you opened unless they want it, and confirm with
   `web_login_status`.

If anything in 3A goes wrong (the tab won't open, the extension stops answering), switch to 3B from the
step they're on rather than retrying.

### 3B. By hand

1. **Open a terminal in the doorloop-mcp folder.**
   - Mac: "Open the Terminal app (press Cmd+Space, type Terminal, press Enter). Then type
     `cd ~/doorloop-mcp` and press Enter."
   - Windows: "Open PowerShell from the Start menu. Then type `cd ~\doorloop-mcp` and press Enter."
   - If the folder is somewhere else (you can usually tell from where this server runs), give that path.
2. **Start the script.** "Type `npm run web-login` and press Enter. It shows four steps and waits. Leave
   that window open."
3. **Open DoorLoop in Chrome.** "In Chrome, go to DoorLoop and sign in the way you normally do. Then click
   **Properties** in the menu on the left."
4. **Open Chrome's developer tools.** "Press **Cmd+Option+I** (Mac) or **F12** (Windows). A panel opens at
   the side or bottom. Click the **Network** tab at its top. Then reload the page (Cmd+R or F5)."
5. **Find a DoorLoop request.** "In the **Filter** box at the top of that panel, type `api`. A list of
   lines appears. You may need to scroll it, or click the **Name** column header to sort it. Find the one named **me** (or **dictionary**; any line in the list works). There's
   no need for the one named just `properties`: that's the page itself, not DoorLoop's data."
6. **Copy it.** "Right-click that line and choose **Copy**, then **Copy as cURL**. On Windows there are
   two, **Copy as cURL (cmd)** and **Copy as cURL (bash)**; either works. Not **Copy all as cURL**, **Copy
   as PowerShell**, **Copy as fetch** or **Copy link address**. Don't paste it anywhere, not even here."
7. **Finish in the terminal.** "Go back to the terminal window and press **Enter**. It checks the login
   with DoorLoop for about a minute, then says **Saved your DoorLoop web login** and when it expires.
   Tell me when you see that, or copy what it printed here (it never shows the login itself)."

A good run prints something like this (from Rico's Mac, 2026-12-06; the company address and names may
differ slightly):

```
Checking the login against bslm.app.doorloop.com (read-only: DoorLoop's "who am I" call)...
  The copied request carries: authorization, cookie, tokenid, user-agent
  Authorization header alone: rejected (HTTP 401)
  Cookies DoorLoop needs: browser_session_id, token, csrfToken
  Headers DoorLoop needs: cookie, tokenid

Saved your DoorLoop web login for bslm.app.doorloop.com to the keychain.
It expires on 12/22/2026, 10:31:02 PM (in about 17 days).
```

"Authorization header alone: rejected" is normal: DoorLoop needs the `tokenid` header and its sign-in
cookies (including `csrfToken`), and the script keeps exactly those. Then run
`npm run web-login -- --check` yourself; it should print `works` and the same expiry.

You can close the developer tools panel afterwards. Nothing needs to restart: the server reads the saved
login on each call. Call `web_login_status` again to confirm, then carry on with what the user asked for.

What the script uses (checked in Rico's Chrome on 2026-12-03 and on his Mac on 2026-12-06): every request
DoorLoop's web app makes to `<company>.app.doorloop.com/api/` carries an `Authorization: Bearer ...` header,
a `tokenid` header and the sign-in cookies, and no CSRF header, even on POSTs. What actually works outside
Chrome is `tokenid` plus the cookies `browser_session_id`, `token` and `csrfToken`. The Properties page loads its list with POSTs, so there is no
`properties?...` GET line to copy. The script only takes the headers from the copied line and checks them
against `GET /api/auth/me` (401 without a login), so any line from the list works, POSTs included, and the
copied request is never sent again. `csrf-token` answers without a login, which is why replaying the
copied request (the old behaviour) could save an empty login.

## 4. If something goes wrong

What the script says, and what to tell the user:

| The script says | Tell the user |
| --- | --- |
| "Run this yourself in a terminal window." | It has to be typed into their own Terminal or PowerShell window, not run by you. Go back to step 1. |
| "The clipboard doesn't hold a copied request." | Something else got copied after step 6, or the copy didn't take. Run `npm run web-login` again and redo steps 5 and 6. |
| "The clipboard holds a web address" | They copied a link or the page address, which carries no login. Redo step 6 and pick **Copy as cURL**. |
| "That was "Copy as PowerShell"" (or fetch, or "Copy all as cURL") | Wrong item in the Copy menu. Redo step 6 and pick **Copy as cURL** (on Windows, cmd or bash). |
| "That request carries no login" | They copied a line with no sign-in in it. Redo steps 5 and 6 and pick the line named `me`. |
| "Couldn't read the copied request" | A copy this script doesn't understand. Make sure they're on the latest version (`npm run update`), then redo steps 2 to 7. |
| "...not DoorLoop's /api/." | They copied the page itself (named `properties`) or a line that isn't DoorLoop's. Make sure the filter says `api` and pick the line named `me`. |
| "DoorLoop rejected even the full copied request." | Their DoorLoop sign-in in Chrome has ended. Reload DoorLoop in Chrome (sign in again if asked), then redo steps 2 to 7. |
| 401 from `npm run setup` or `npm run set-key` ("DoorLoop didn't accept the key" / "refused that key") | They put a token from Chrome's developer tools in as the API key. That token is the web login and only goes through `npm run web-login`. The API key is made in DoorLoop under Settings > API keys ("Zapier & API Keys"); run `npm run set-key` with that. |
| "The trimmed login didn't work on a final check." | A one-off hiccup. Run it again. |
| "No keychain helper for this platform." | On Linux, `secret-tool` is missing. See the Linux part of [INSTALL-AGENT.md](INSTALL-AGENT.md). |

On a Mac, a Keychain window may ask to allow access the first time the server or `--check` reads the saved
login. Tell the user it's expected and to click **Always Allow** (or **Allow**).

If **Copy as cURL** isn't in the menu, they right-clicked outside the list of requests: right-click
directly on a request's name. If the list is empty, reload the page with the panel open.

## Removing it

`npm run web-login -- --delete` removes the saved web login. Signing out of DoorLoop in Chrome also stops
it working.
