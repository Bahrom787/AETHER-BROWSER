# Development

## Requirements

- Node.js 22.12 or later and npm.
- Windows 10+, macOS 12+ or a Linux desktop to run the app.
- To package for Windows, build on Windows; for macOS (DMG, Universal), build on macOS.

## Everyday commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Starts Aether with hot reload for the UI and internal pages. |
| `npm run build` | Builds main, preloads and renderer into `out/`. |
| `npm start` | Runs the built app. |
| `npm run typecheck` | TypeScript for both the Node and web sides. |
| `npm run lint` | ESLint, including rules that forbid turning off Chromium protections. |
| `npm test` | Unit tests with Vitest (`tests/unit`). |
| `npm run test:e2e` | Builds, then drives the real app with Playwright (`tests/e2e`). |
| `npm run test:all` | All of the above in order. |
| `npm run dist:win` / `dist:mac` / `dist:linux` | Installers in `release/<version>/`. |
| `npm run dist:dir` | An unpacked app for a quick smoke test. |

Set `AETHER_DEBUG=1` to print layout, navigation and console messages from the main process.

## End-to-end tests

The tests start the built app with a fresh temporary profile. Keyboard shortcuts are handled
in the main process (`before-input-event`), which synthetic DevTools key events do not reach,
so the palette test sends a real key press with `xdotool` on Linux and falls back to running
the command by id elsewhere. The test records which path it used as an annotation.

On Linux without a display:

```bash
xvfb-run -a -s "-screen 0 1440x900x24" npx playwright test
```

Never add `--no-sandbox` to make a test pass. If Chromium's sandbox cannot start on a CI runner
(Ubuntu 24.04 restricts user namespaces through AppArmor), lift the runner's restriction the
way `.github/workflows/ci.yml` does.

## Continuous integration

- `ci.yml` runs on pushes to `main` and on pull requests: typecheck, lint, unit tests, build
  and end-to-end tests on Ubuntu, then unsigned Windows (x64, ARM64) and macOS packages,
  uploaded as workflow artifacts.
- `release.yml` runs only when started by hand. It builds installers and attaches them to a
  draft GitHub release that stays hidden until someone publishes it. Protect the `release`
  environment with required reviewers so each run needs an approval.

## Signing and updates

Nothing is signed by default. To sign, add these secrets to the `release` environment:

- Windows: `CSC_LINK` (base64 .pfx) and `CSC_KEY_PASSWORD`.
- macOS: `CSC_LINK`, `CSC_KEY_PASSWORD`, `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`,
  `APPLE_TEAM_ID` for notarisation.

To turn on updates, set a `publish` provider in `electron-builder.yml` (for example GitHub
releases). Installed builds then get an `app-update.yml` and the About page can find updates.
macOS only installs updates for signed apps.

## Project layout

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). Security rules are in
[docs/SECURITY.md](docs/SECURITY.md).
