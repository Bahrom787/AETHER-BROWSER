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
- AI chat (stage 4), in the side panel, on its own page `aether://ai` (View → AI Chat, or
  "Open in a tab" in the panel) and beside a page in split view:
  - saved chats per profile with search, rename, pin, folders, delete, and export to Markdown
    or plain text;
  - answers rendered as Markdown with tables, formulas (KaTeX) and highlighted code with
    "Copy code"; copy, edit and resend, regenerate and delete for each message; a timer while
    an answer is generated, and Stop;
  - modes: General, Coding, Study, Research, Summarize, and Translate to Russian, English or
    Uzbek, plus your own modes (from scratch or from a preset) and a default mode;
  - the current page or another open tab, and up to five text files (button, paste or
    drag and drop), attached with a preview of exactly what will be sent, with card numbers,
    keys and passwords removed and a warning for text that tries to instruct the AI;
  - connection templates: this computer, home computer over a private network, LM Studio,
    Ollama, llama.cpp, OpenRouter, OpenAI, Anthropic, Gemini and a custom server;
  - model parameters in Settings → Connections, with suggested values for a local 30B model
    (context 8192, temperature 0.3) and "Reset to server defaults";
  - an AI performance view: active and waiting requests, server latency, average time to
    first token and speed, errors, and the last requests. It does not show GPU or memory use,
    which the server API does not report.
  - "AETHER Intelligence" in the page menu: explain, explain code, summarize or translate
    (Russian, English, Uzbek) the selection, and explain, summarize, list key ideas, make study
    notes or analyze documentation for the whole page. The prompt and the selection or page are
    put in the assistant with the usual preview; nothing is sent until you press Send. On
    `aether://ai` several tabs can be attached to one message to compare them;
  - each connection shows when it last worked, also after a restart, and when it is down the
    assistant offers your other connections (paid services marked) without switching by itself.
- The side panel can be resized by dragging its edge or with the arrow keys; double-click
  resets it.
- Dev Studio (the developer panel, renamed from Developer Mode): a Console section with the
  page's errors and warnings since it loaded; a Speed section with LCP, FCP, CLS, DOM size,
  JavaScript memory and transfer by resource type; visual comparison of the visible area before
  and after a change, with changed pixels in red; responsive design mode that shrinks a large
  emulated screen to fit the window; phone, tablet and desktop sizes side by side in split
  view; the page's colour palette; a WCAG contrast checker; Open Graph, Twitter card, canonical,
  robots, manifest and icon tags with a link preview. "Explain with AI" on console messages,
  speed figures and accessibility findings opens the assistant with them attached; nothing is
  sent until you press Send. Network requests stay in the standard DevTools.
- Reader mode (Ctrl+Alt+R / ⌘⌥R, the book button in the toolbar, or "Open in reader mode" in the
  page menu): the article without navigation and ads, with text size, font, line height, width
  and light, dark or sepia colours; contents from the headings; search in the article;
  notes; "Save offline" into a reading list at `aether://reader/`; a bookmark of the original
  page; Focus, which hides the interface with Immersive mode and brings it back; and Summarize,
  Key ideas or Translate (Russian, English, Uzbek) with your AI connection, which attach the
  article to the assistant and wait for you to press Send. The reader reads only what the page
  already shows you; pages that ask not to be archived (robots `noarchive`) are not saved.
- Media Center (Ctrl+Alt+M / ⌘⌥M, Tools menu, or the music button that shows in the toolbar
  while a tab plays): every tab that played audio or video, with the title and artist the page
  gives through the Media Session API, play and pause, position, volume, tab mute,
  picture-in-picture and a button to go to the tab. The controls act on the page's own player
  in the main frame, the way its own buttons would; pages that turn picture-in-picture off keep
  it off, and protected (DRM) streams are not touched beyond play, pause and volume. Artwork is
  shown only from https addresses. Players inside frames from other sites are not listed.
- Bookmarks: Favorites, tags (shown in the side list and found by search), sorting by name,
  date or address, import from a bookmarks.html file exported by Chrome, Edge, Firefox or
  Safari (into a new "Imported" folder, web addresses only), export to bookmarks.html, and
  "Find duplicates", which keeps the oldest bookmark of each page with the tags of the others.
- History: a date filter (today, yesterday, last 7 or 30 days, or chosen dates), "Group by
  site", and the number of visits of each page.
- Downloads: time left next to the speed; a warning on files that can run programs (installers,
  scripts, apps), which open only after a second confirmation; a note when a file came over
  plain http from another computer, and when it was saved under a new name because the name
  was taken; a button that opens the downloads folder.
- Spaces: new workspaces from templates (Development, Study, Work, Reading, Projects, Personal);
  save a workspace's tabs as a set, or archive the workspace (its tabs are kept as a set and it
  closes); search saved sets by name, page title or address; open a set again as a workspace in
  the profile it was saved from (only its first tab loads, the rest wait asleep); export all
  spaces and saved sets to a JSON file and import them back as saved sets. Only addresses,
  titles and pins are kept: cookies and logins stay in the profile's own session.
- Tabs: the command palette can search the text of the open tabs when you ask for it (pages
  that are asleep are not woken or searched); picking a result opens the tab with the words
  highlighted. The palette shows a preview of the selected tab, taken when you last left it;
  previews stay in memory and are dropped when the tab navigates or closes.
- Themes: eight new presets (Ocean, Graphite, Emerald, Frost, Sunset, Monochrome, Paper, Liquid
  Crystal) next to the twelve that were there; the gallery in Aether Studio filters by dark,
  light, both or your own themes and finds a theme by name. A test checks that body text has at
  least 7:1 contrast on every built-in theme.
- Start page: four new widgets (Continue: recently closed tabs, which come back with their
  history, and archived workspaces; Workspaces; AI server, showing the state Aether last saw
  for the active connection with "Check now"; Local projects from Dev Studio) and a minimal
  mode with only the search box. The widget layout is kept while minimal mode is on.
- Extensions page: each extension shows its icon, version, author, API permissions and site
  access (host permissions and content script matches), and lists, in plain words, the
  permissions and manifest keys that Electron does not provide (for example context menus,
  notifications or a side panel) or does not document. Extensions can be turned off and on
  without removing them, pinned to the toolbar (the button opens the popup in the extensions
  panel), opened on their options page, searched, and removed (the folder stays on disk).
  A folder that no longer loads stays in the list with the reason. An "Extensions" toolbar
  button can be added in Aether Studio.
- Database schema v4: a table for saved articles, per profile. The database is copied to
  `aether.db.backup-v3` before the upgrade.
- Database schema v5: bookmark tags and favorites, and a table for saved tab sets. The database
  is copied to `aether.db.backup-v4` before the upgrade; existing bookmarks keep everything they
  had and start with no tags.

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
- The database moves to schema version 3 for saved chats (copy kept as `aether.db.backup-v2`).
- "Providers" in Settings is now "Connections".
- Only `aether://ai` can use the chat channels; key management is limited to `aether://ai` and
  `aether://settings`. A streamed answer goes only to the page that asked for it.
- LM Studio and Ollama default to `127.0.0.1` instead of `localhost`, which could resolve to
  IPv6 and look like a stopped server.
- AI errors name the cause and the next step: server not running, no model loaded, model not
  found, out of memory, context too long, token needed, time limit reached.

### Fixed
- The profile picked for a workspace in Settings was not saved.
- A tab playing a video with the sound off could be put to sleep in the background, which
  stopped the video.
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
