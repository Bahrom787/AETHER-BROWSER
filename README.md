# Aether Browser

> **Это предыдущая версия.** Актуальный браузер — [PROJECT-DARK](https://github.com/Bahrom787/PROJECT-DARK).
> Как перенести данные и план архивации — [docs/ARCHIVE_PLAN.md](docs/ARCHIVE_PLAN.md).

A desktop browser for Windows and macOS built on Electron and Chromium, with a Liquid Glass
interface you can reshape: themes, tab layouts, interface modes, a Bento start page, split view,
workspaces, a command palette, developer tools and an AI sidebar that works with your own keys.

> Русский: Aether — настольный браузер на Electron (Chromium) для Windows и macOS. Сборка,
> запуск и проверки описаны ниже и в [DEVELOPMENT.md](DEVELOPMENT.md). Что проверено, а что
> нет, перечислено в разделе «Status».

## Status

Version 0.1.0, early development. What has been verified, and how:

| Area | Linux container | Windows / macOS |
| --- | --- | --- |
| Typecheck, ESLint, 87 unit tests | Passing (locally and in GitHub Actions) | Same code; CI runs them on Linux |
| 11 end-to-end tests in a real Electron window (Playwright + Xvfb) | Passing (locally and in GitHub Actions) | Not run yet |
| Packaged app starts (`electron-builder --dir`) | Yes | Not run yet |
| NSIS / portable EXE (x64, ARM64), DMG (x64, ARM64, Universal) | — | Built successfully in GitHub Actions (unsigned; macOS ad-hoc signed); not opened on a real machine yet |
| Mica / Acrylic, Snap Layouts, macOS vibrancy and traffic lights | Written against Electron's documented APIs | Not checked on real machines yet |
| Code signing, notarisation, update feed | Not configured on purpose | Needs certificates and a feed from the maintainers |

Electron 45 (Chromium 156) supports Windows 10 and later and macOS 12 Monterey and later.
Aether does not pin an older, unsupported Electron to reach older systems.

## Features

- **Browsing:** tabs (pin, mute, duplicate, coloured groups, drag to reorder, reopen closed),
  an address bar with suggestions from history, bookmarks and open tabs, find in page, zoom,
  print, save page, screenshots, Chromium's PDF viewer, downloads with pause and resume,
  per-site permissions, cookies and cache, session restore and DevTools.
- **Interface modes:** Standard, Compact, Immersive, Pure and Custom presets (auto-hide, edge
  sensitivity, delay, opacity, animation, remembered per site, restore on exit). Window full
  screen, page (HTML5) full screen and the interface mode are separate. There is always a way
  out: Esc twice, Ctrl+Shift+F (⌘⇧F on macOS) or the edge of the screen.
- **Aether Studio** (`aether://studio`): 12 built-in themes plus your own, colours, glass blur
  and transparency, corner radius, fonts, sizes, animation, background (shader, gradient,
  colour, image or video), tab layouts (top, bottom, left, right, floating, icons only),
  toolbar order by drag and drop, window controls, saved looks, JSON import and export, reset.
  Changes show live.
- **Start page:** a Bento grid of movable, resizable widgets (greeting, clock, search, quick
  links, focus timer, recent sites, to-do, notes). Animations pause when the window is not in
  focus and in Eco mode.
- **Workspaces and profiles:** each workspace has its own tabs, groups, colour, icon and theme.
  Each profile has its own cookies, storage and cache.
- **Split view:** two panes side by side or stacked, or a 2×2 grid; resizable, each pane
  navigates on its own, and one pane can be maximised.
- **Command palette:** Ctrl+K / ⌘K with fuzzy search over commands, tabs, bookmarks and
  history. Every shortcut can be changed in Settings → Keyboard shortcuts, with conflict checks.
- **Extensions panel:** Ctrl+Shift+X / ⌘⇧X, or *Extensions panel* in the command palette.
  A floating panel over the page that lists loaded extensions and opens their popup or options
  page. It works in every interface mode, Immersive, Pure and Custom included, without leaving
  full screen. Opening it does not take the keyboard from the page; Esc closes it.
  In tests with a sample MV3 extension, popups could use `chrome.runtime`, `storage`, `tabs`,
  `scripting`, `action`, `i18n`, `management`, `permissions` and `alarms`, content scripts ran
  and the background service worker answered messages. `contextMenus`, `notifications` and
  `sidePanel` are not available. Loading is for unpacked extensions only.
- **Developer mode:** local projects (localhost), page info, viewport sizes, colour picker,
  basic accessibility checks, a JSON viewer, temporary CSS, a gradient generator, screenshots.
- **AI sidebar:** OpenRouter, OpenAI, Anthropic, Gemini, Ollama, LM Studio and any
  OpenAI-compatible server. You pick the model and bring the key. Keys are encrypted with the
  operating system's keychain (Electron `safeStorage`). Page text is sent only when you choose
  to include it, and remote providers ask you to confirm first.
- **Performance:** sleeping tabs, Performance / Balanced / Eco modes, recovery when a tab
  crashes, and a memory and CPU view (`aether://performance`).
- **Updates:** built on electron-updater, and only when you press *Check for updates* in
  `aether://about`. Nothing downloads or installs on its own.

## Security

Web pages run with Chromium's sandbox, context isolation, no Node.js integration and web
security on. Aether never turns these off, its developer tools included. IPC is checked by
sender: the browser UI and the internal `aether://` pages each get a fixed list of channels,
and web pages get none. See [docs/SECURITY.md](docs/SECURITY.md).

Extensions: Aether can load unpacked extensions through Electron's extension support, which
covers only part of the Chrome extension APIs. Most Chrome Web Store extensions will not work.
The extensions panel shows a page as it is: it does not hide from a site that you switched to
the panel, and it does not change what a page can learn about focus or visibility.

## Getting started

Requires Node.js 22.12 or later.

```bash
npm ci
npm run dev        # starts the browser with hot reload
```

Checks and builds:

```bash
npm run typecheck
npm run lint
npm test           # unit tests (Vitest)
npm run test:e2e   # builds, then runs Playwright against the real app
npm run dist:win   # NSIS + portable, x64 and ARM64 (run on Windows)
npm run dist:mac   # DMG for x64, ARM64 and Universal (run on macOS)
```

More in [DEVELOPMENT.md](DEVELOPMENT.md), [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md),
[docs/LIBRARIES.md](docs/LIBRARIES.md) and [CHANGELOG.md](CHANGELOG.md).

## Known limitations

- A tab moved to another workspace keeps the profile (cookies and storage) it was opened in.
- On Windows the caption buttons come from `titleBarOverlay`. In Pure mode Aether shrinks the
  overlay to zero height; this has not been checked on Windows yet.
- The interface is in English for now.
- Installers built by CI are unsigned, so Windows SmartScreen and macOS Gatekeeper will warn.

## License

MIT
