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
