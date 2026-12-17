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

### Connection indicator

The address bar shows one of these states for the current page:

| State | When |
| --- | --- |
| Secure (lock) | `https://` and Chromium accepted the certificate |
| Local | `http://` to `localhost`, `127.0.0.1` or `::1` only; any other host is "Not secure" |
| Not secure | Any other `http://` page, or an unknown scheme |
| File | `file://` pages |
| Internal | Aether's own `aether://` pages, `view-source:` and DevTools |
| Error | The certificate or TLS handshake failed (Chromium codes -200 to -299 and the TLS codes listed in `isTlsError`) |

Certificate checks stay on. When a certificate fails, Aether shows its error page and keeps
the address that failed in the address bar; it never offers to ignore the error.

### Profiles

Each profile has its own Chromium session (`persist:profile-<id>`), so cookies, cache,
localStorage, IndexedDB and service workers are separate. History, address bar suggestions,
bookmarks and site permissions are stored per profile in the database as well. A tab always
uses the profile of its workspace; moving it to another profile's workspace reloads it in the
new session.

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
- Keys and tokens are decrypted only in the main process, sent only in request headers to the
  server they belong to, and never reach a renderer, a log, the settings file or an exported
  theme. An address with a user name or password in it is refused.
- Server addresses are sorted by where they are (`src/shared/network.ts`): this computer
  (loopback), a private network (LAN, Tailscale, other VPNs) or the internet. Plain `http://`
  is accepted on this computer and on private networks only; internet servers need `https://`
  and a valid certificate.
- Nothing from a page is sent unless the user chooses to include it. Before page text goes to a
  server that is not on this computer, Aether asks each time and says whether the server is on
  the private network or the internet, and reminds the user to check the organization's rules
  (the prompt can be turned off in Settings → AI assistant).
- "Find local servers" only probes fixed loopback ports. Aether never scans the network.
- Aether never switches to another provider, paid or not, by itself.
- The assistant has no tools: it cannot run commands, read files or act in pages. Its system
  prompt says so and tells it never to claim it browsed, searched or ran anything.
- Page text and attached files are marked as untrusted data (`<<<BEGIN UNTRUSTED …>>>`) and the
  model is told not to follow instructions inside them. Lines that look like instructions to an
  AI are shown to the user as a warning before sending; nothing is ever acted on.
- Before page text or a file is sent, the user sees exactly what will go. Card numbers that pass
  the Luhn check, API keys and tokens, private keys, IBANs and `password: …` values are removed
  first (Settings → AI assistant → Modes and privacy, on by default). This is a safety net, not
  a guarantee: the preview is the real check.
- Answers are rendered without raw HTML. Images in answers are not loaded (they could be used
  to track that an answer was read); links open as normal tabs only for `http(s)` and only
  when clicked.
- Chats are stored in the profile's database (`ai_chats`, `ai_messages`) and are separate per
  profile. Only `aether://ai` and the side panel can read them; other internal pages are
  refused by `PAGE_ONLY_CHANNELS` in `src/shared/ipc.ts`. The same table keeps key management
  on `aether://ai` and `aether://settings` only.
- A streamed answer goes only to the page or panel that asked for it, and only that page can
  stop it. Closing or navigating that page stops the request.
- See [REMOTE_AI_SETUP.md](REMOTE_AI_SETUP.md) for reaching a home computer safely; LM Studio's
  port must never be exposed to the internet.

## Updates and releases

- Aether checks for updates only when the user asks. CI never publishes; the release workflow
  makes a draft release only when a maintainer starts it by hand.
- No certificates, tokens or keys live in the repository. `.gitignore` blocks common key and
  certificate files; signing material comes from CI secrets.

## Reporting a problem

Please open a private security advisory on GitHub rather than a public issue.
