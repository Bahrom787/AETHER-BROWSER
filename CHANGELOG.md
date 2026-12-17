# Changelog

All notable changes to Aether Browser are listed here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses semantic versioning.

## [Unreleased]

### Added
- Extensions panel (Ctrl+Shift+X / ⌘⇧X and the command palette): a floating panel over the
  page that opens extension popups and options pages in every interface mode, Immersive, Pure
  and Custom included, without leaving full screen. It does not move focus from the page.
- Extensions now show their localized name, description and icon.
- A sample MV3 extension in `tests/fixtures` and an end-to-end test that records which
  `chrome.*` APIs its popup can use.
- A "Local" connection badge for plain `http://` pages on this computer (`localhost`,
  `127.0.0.1`, `::1`), which are neither secure nor a risk on the network.
- History search can be limited to a date range.
- LM Studio and other local servers: a live connection status in the assistant and in
  Settings, which re-checks and reconnects by itself while the assistant is open; the model
  list comes from the server, with LM Studio's quantization and load state when available, and
  the loaded model is selected when none is chosen; "Find LM Studio or Ollama on this computer"
  checks the usual local ports only; an optional encrypted API token for local servers.
- Per-provider sampling parameters (temperature, top P, max tokens, stop sequences, seed,
  repeat penalty, extra system prompt), a context length used to keep long conversations within
  the model's context, and connect, first-token and pause time limits.
- Reasoning from models such as Qwen3 is folded under "Reasoning" and left out of later turns.
- Under each answer: time to first token, total time and, when the server reports them, tokens
  and tokens per second.
- docs/LM_STUDIO_SETUP.md.
- Remote AI servers on a private network: plain `http://` is accepted for LAN and VPN addresses
  (Tailscale `100.64.0.0/10` and `*.ts.net`, RFC 1918, IPv6 unique-local, `.local`, `.lan`),
  and the assistant shows whether a server is on this computer, a private network or the
  internet. docs/REMOTE_AI_SETUP.md explains Tailscale Serve, which keeps LM Studio off the
  network and the internet.

### Changed
- History, address bar suggestions, top sites, bookmarks and site permissions now belong to a
  profile, like cookies and cache already did. The database moves to schema version 2 on first
  start: everything already saved goes to the Default profile, and a copy of the old database is
  kept next to it as `aether.db.backup-v1`. A database from a newer Aether is refused instead
  of being changed.
- Moving a tab to a workspace with another profile reopens the page in that profile's session,
  with its back and forward history, instead of keeping the old profile's cookies.

- Requests to the same AI server now run one after another instead of in parallel.
- Only loopback addresses count as "this computer": `.local` names used to skip the question
  before page text was sent, though they are other computers on the network. Aether now asks
  before page text goes to any server that is not on this computer.
- An AI server address with a user name or password in it is refused.
- LM Studio and Ollama default to `127.0.0.1` instead of `localhost`, which could resolve to
  IPv6 and look like a stopped server.
- AI errors name the cause and the next step: server not running, no model loaded, model not
  found, out of memory, context too long, token needed, time limit reached.

### Fixed
- A reopened closed tab lost its back and forward history.
- A muted tab played sound again after it slept and woke.
- A tab whose page crashed and was reloaded went back to sleep at once, because the event from
  the old, destroyed page was applied to the new one.
- A tab that went to sleep twice before waking lost its history.
- Look-alike hosts such as `localhost.evil.example` were shown as safe local pages.
- The address bar showed the internal error page instead of the address that failed, and a
  failed load replaced the connection state with "internal".
- More certificate and TLS failures (for example a revoked or mismatched certificate) are shown
  as certificate errors instead of a generic load error.
- A page that stops responding shows one dialog, not one per hang event.

## [0.1.0] - 2026-12-16

First development version. Nothing has been released yet.

### Added
- Electron 45 browser shell with tabs as `WebContentsView`s, an address bar with suggestions,
  history, bookmarks with folders, downloads, find in page, zoom, printing, PDF viewing,
  context menus, per-site permissions, cookies and cache, session restore and DevTools.
- Interface modes: Standard, Compact, Immersive, Pure and Custom presets, separate from window
  and page full screen, with a guaranteed way out.
- Aether Studio with 12 built-in themes, custom themes, layouts, toolbar editing, backgrounds,
  saved looks and JSON import/export.
- Bento start page with movable, resizable widgets.
- Workspaces, profiles with isolated sessions, tab groups, split view and the command palette
  with rebindable shortcuts.
- Developer mode tools and an AI sidebar for OpenRouter, OpenAI, Anthropic, Gemini, Ollama,
  LM Studio and OpenAI-compatible servers, with keys kept in the system keychain.
- Sleeping tabs, performance modes, tab crash recovery and a performance page.
- Opt-in update checks through electron-updater.
- Unit tests (Vitest), end-to-end tests (Playwright for Electron), ESLint rules that block
  turning off Chromium's protections, packaging config for Windows and macOS, and CI.
