# Architecture

Aether has three kinds of code, each in its own process type, plus shared code used by all.

```
src/
  main/        Electron main process: windows, tabs, sessions, storage, IPC, AI, updates
  preload/     Small preloads for the browser UI and the internal pages (typed bridges)
  renderer/
    ui/        The browser chrome (tabs, address bar, sidebars, palette), React
    internal/  aether:// pages (new tab, settings, studio, history, bookmarks…), React
    common/    Shared React pieces, theme engine, store, glass and shader effects
  shared/      Pure TypeScript used everywhere: types, settings schema, themes, commands,
               URL rules, fuzzy search, fullscreen presets, dashboard grid, IPC contract
```

## Windows and tabs

- One `BrowserWindow` per window shows the UI (`renderer/index.html`).
- Each tab is a `WebContentsView` added to the window's content view. The UI does not draw web
  pages; it measures where they belong and sends `views:layout` with a rectangle per visible
  tab. The main process applies `setBounds` and `setVisible` (`TabManager.applyLayout`).
- Split view sends several rectangles at once. Panels and dialogs that must sit above the page
  (palette, menus) ask the main process for a screenshot of the visible tabs, show it, and hide
  the real views until they close, because native views always draw above HTML.
- The extensions panel is the exception: it stays live over the page. It is a native view of
  its own (`aether://extpanel`, `main/managers/extension-panel.ts`). The UI places an invisible
  anchor in the page area and sends its rectangle with `ext:panel`; the main process puts the
  panel there and raises it above the tabs after each layout. An extension's popup or options
  page is a second native view inside the panel, placed with `ext:pageBounds`. Electron does
  not show extension action popups by itself, so this is where they appear.
- `BrowserModel` (`main/model.ts`) is the single source of truth for tabs, groups, workspaces,
  profiles and splits. Every change produces a `BrowserSnapshot` that is broadcast to the UI
  and the internal pages, and persisted for session restore.

## Profiles and sessions

`SessionManager` creates one persistent session per profile (`persist:profile-<id>`) and
installs permission handling, downloads, certificate recording, the `aether://` protocol and
the user agent on each. Workspaces point to a profile; tabs live in their workspace.

## Storage

`AppDatabase` wraps `node:sqlite` (built into Electron 45's Node 24) with WAL mode and
migrations. It holds history, bookmarks, permissions, downloads and the settings. Settings are
stored as JSON and read with a lenient zod parse, so a damaged value falls back to its default
instead of crashing the app.

## Commands and shortcuts

`shared/commands.ts` lists every command with a default accelerator. Shortcuts are matched in
the main process in `before-input-event`, so they work while a web page has focus and a page
cannot intercept them. Main-process commands run there; UI commands are forwarded as a
`command` event. The palette, menus and context menus call the same command ids.

## Interface modes

`FullscreenManager` keeps three separate states: the window's full screen, a page's HTML5 full
screen and the interface mode (Standard, Compact, Immersive, Pure, Custom). Auto-hide modes
watch the cursor near the screen edges from the main process, because the page view covers the
UI. Esc twice and the exit shortcut always restore the interface.

## IPC

`shared/ipc.ts` is the contract: request channels with their argument and return types, and
event channels. `main/ipc.ts` routes requests and checks each sender (see SECURITY.md). The
preloads expose only the allowed channels for that kind of page.

## AI

`AiManager` builds requests for each provider (`ai/providers.ts`), streams server-sent events
back to the UI, and keeps keys encrypted with `safeStorage`. Requests go from the main process,
so keys never reach a renderer.

## Updates

`UpdateManager` wraps electron-updater with automatic download and install turned off. It only
runs from the About page. A feed must be configured through electron-builder's `publish`
setting before installed builds can find updates.

## Build

electron-vite builds the main process (ESM), the preloads (CommonJS, required for sandboxed
preloads) and two renderer entries. electron-builder packages the result (`electron-builder.yml`).
