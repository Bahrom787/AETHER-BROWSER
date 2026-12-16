# Security model

Aether is a browser, so it runs code from any website. The rules below keep that code away
from the operating system and from Aether's own privileged parts. None of them is relaxed for
developer tools, tests or convenience.

## Web pages

- Every tab is a `WebContentsView` with `sandbox: true`, `contextIsolation: true`,
  `nodeIntegration: false`, `webSecurity: true` and `allowRunningInsecureContent: false`.
  ESLint (`no-restricted-syntax` in `eslint.config.js`) fails the build if any of these is
  turned off in the main process.
- Web pages get no preload and no IPC channels at all.
- `<webview>` is refused (`will-attach-webview`), new windows go through the tab manager, and
  a tab may only open `http`, `https`, `file`, `about:blank`, `view-source`, DevTools and the
  known `aether://` pages.
- Certificate checks stay with Chromium: `setCertificateVerifyProc` always answers `-3`
  ("use Chromium's result") and only records the certificate for the page info panel. Pages
  with certificate errors are not loaded; there is no "proceed anyway" switch.
- Site permissions (camera, microphone, location, notifications, clipboard…) are denied unless
  the user allows them in Aether's prompt. Decisions are stored per site and can be removed in
  Settings → Privacy & security. Global Privacy Control is sent by default.
- Each profile has its own persistent session (`persist:profile-<id>`), so cookies, storage and
  cache never leak between profiles.

## Aether's own pages

- The browser UI (`index.html`) and the internal pages (`aether://settings`, `studio`, …) run
  sandboxed with context isolation. Each has a small preload that exposes a typed bridge.
- `src/main/ipc.ts` checks the sender of every message:
  - UI channels only from the main frame of the UI window;
  - internal channels only from a top-level `aether://` page in a tab, and only from pages
    that need them (the error page and JSON viewer get none);
  - the extensions panel (`aether://extpanel`) only from its own view, never from a tab, with
    a short list of channels: read state and settings, list and load extensions, and open or
    close an extension page inside the panel;
  - everything else is refused.
- Arguments are validated (`str`, `num`, `oneOf`, `strArray`, zod schemas for settings and
  imported themes; imports are capped at 512 KB).
- Production builds add a strict Content Security Policy to the UI; internal pages get theirs
  from the protocol handler.

## Extension pages

- An extension's popup or options page opens in its own sandboxed `WebContentsView` with
  context isolation, no Node.js and no Aether preload, so it gets only the `chrome.*` APIs
  Electron gives extensions. It cannot navigate away from its own `chrome-extension://`
  origin; web links open as normal tabs.
- Only paths inside the extension folder are opened (`main/extension-manifest.ts`).
- The panel never moves focus on its own and never changes what pages see about focus or
  visibility (`blur`, `visibilitychange`, `document.hasFocus`). A page sees an ordinary blur
  only when the user clicks into the panel, as with any other window.

## AI assistant

- Keys are encrypted with Electron `safeStorage` (Keychain on macOS, DPAPI on Windows) and
  never written in plain text. If the system cannot encrypt, Aether refuses to save the key.
- Nothing from a page is sent unless the user chooses to include it. For remote providers Aether
  asks each time before sending page text (this prompt can be turned off in Settings → AI
  assistant). Local providers (Ollama, LM Studio) stay on the machine.
- The assistant has no tools: it cannot run commands, read files or act in pages.

## Updates and releases

- Aether checks for updates only when the user asks. CI never publishes; the release workflow
  makes a draft release only when a maintainer starts it by hand.
- No certificates, tokens or keys live in the repository. `.gitignore` blocks common key and
  certificate files; signing material comes from CI secrets.

## Reporting a problem

Please open a private security advisory on GitHub rather than a public issue.
