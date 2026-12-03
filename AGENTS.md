# DoorLoop MCP server: notes for AI agents

This repo is an MCP server for the DoorLoop property-management API, plus skills built on it (see
[README.md](README.md) for the tools and skills). These notes are for agents (Claude Code, Codex and others)
working in this repo or helping a user run it.

## Guides

- **Installing, setting up or updating:** follow [INSTALL-AGENT.md](INSTALL-AGENT.md).
- **Adding units or properties, or the "web login" is missing or expired:** follow
  [WEB-LOGIN-AGENT.md](WEB-LOGIN-AGENT.md). It covers checking for the saved web login and walking the user
  through `npm run web-login` to save or renew it, step by step.

## Rules

- Never ask for, read, or print the DoorLoop API key or the web login (tokens, cookies, headers, copied
  cURL). Both live in the computer's keychain, saved by scripts the user runs in their own terminal.
- Test writes against DoorLoop only on the property 7307 Reservation Drive. Anything that creates records or
  notifies people elsewhere needs the user's explicit yes first.
- There's no CI. Check changes with `npm run build` and `npm run eval:tools`.
