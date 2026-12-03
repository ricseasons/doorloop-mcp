# DoorLoop MCP server: notes for AI agents

This repo is an MCP server for the DoorLoop property-management API, plus skills built on it (see
[README.md](README.md) for the tools and skills). These notes are for agents (Claude Code, Codex and others)
working in this repo or helping a user run it.

## Guides

- **Installing, setting up or updating:** follow [INSTALL-AGENT.md](INSTALL-AGENT.md).
- **Adding units or properties, or the "web login" is missing or expired:** follow
  [WEB-LOGIN-AGENT.md](WEB-LOGIN-AGENT.md). It covers checking for the saved web login and walking the user
  through `npm run web-login` to save or renew it, step by step. With the Claude in Chrome tools, you open
  and reload DoorLoop in their Chrome and they only copy one request; without them, they do every step by hand.

## Contributing

Outside agents are welcome to improve this repo. Work on a branch and open a pull request against `main`
for Rico (`ricseasons`) to review; don't push to `main`.

### Calls that only work through Chrome

Some DoorLoop actions are refused for the API key (usually `405 Access Denied`) and so far could only be
done by filling in DoorLoop's web forms with Claude in Chrome. **When you find one, the fix is a new MCP
tool that makes the web app's call with the stored web login, not a Chrome step.** Chrome is the fallback
for when no web login is saved, not the plan. `create_unit` and `create_property_with_units` in
[src/index.ts](src/index.ts) are the pattern to copy:

1. **Capture the real call.** Ask the user to do the action once in their own Chrome with DevTools' Network
   tab open, on the test property 7307 Reservation Drive, and tell you the request's method and path and
   describe its body fields (or share a screenshot of the Payload tab). Never take the copied cURL, cookies
   or headers; the user's web login is only ever saved by `npm run web-login`
   (see [WEB-LOGIN-AGENT.md](WEB-LOGIN-AGENT.md)).
2. **Check the API key really can't do it.** Try the same call with the API key first (a read, or a write
   on 7307 only, with the user's yes). If it works, use the normal `client` and skip the web login, as
   `upload_lease_file` does.
3. **Add the tool.** Send the call through `asWebUser((web) => web.post(...))`, which uses the saved web
   login and turns a 401 or 403 into "run `npm run web-login`". Any tool that creates or changes records
   takes `confirm` and returns a preview unless it's `true`. Add a comment saying when the call was
   captured and that it's undocumented.
4. **Test it.** Add the route to the fake DoorLoop in [evals/mock/server.mjs](evals/mock/server.mjs)
   (answering 405 without the web login, like `/units/`) and cases in
   [evals/tools.test.mjs](evals/tools.test.mjs) for the preview, the confirmed call with the web login, and
   an expired login. `npm run build` and `npm run eval:tools` must pass. Then try it live on 7307 Reservation
   Drive with the user's yes.
5. **Update the docs.** Add the tool to the table in [README.md](README.md) and the list of web-login
   actions at the top of [WEB-LOGIN-AGENT.md](WEB-LOGIN-AGENT.md). Point any skill that used Chrome for it at
   the new tool, keeping Chrome as the fallback. Record any test records you made in
   [TEST-RECORDS.md](TEST-RECORDS.md) so they can be cleaned up.

### Pull requests

- Keep each pull request to one change, and say in its description how you checked it (build, evals, live
  test and on what record).
- Don't commit secrets, `.env` files, `dist/` or `node_modules/`.
- Write user-facing text (tool descriptions, skills, script output) in plain words: the people using this
  aren't developers.

## Rules

- Never ask for, read, or print the DoorLoop API key or the web login (tokens, cookies, headers, copied
  cURL). Both live in the computer's keychain, saved by scripts the user runs in their own terminal.
- Test writes against DoorLoop only on the property 7307 Reservation Drive. Anything that creates records or
  notifies people elsewhere needs the user's explicit yes first.
- There's no CI. Check changes with `npm run build` and `npm run eval:tools`.
