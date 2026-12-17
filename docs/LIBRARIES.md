# Library evaluation

The brief listed several UI libraries. Each one was checked for licence, fit with React 19 +
Electron, size and runtime cost. Where a library did not fit, Aether has its own small
implementation of the same idea.

| Library | Decision | Why |
| --- | --- | --- |
| shadcn/ui | Used as a pattern, not a dependency | It is copy-in source, not a package. Aether's controls (`src/renderer/common/ui.tsx`) follow its accessible patterns, styled with Tailwind 4. |
| Magic UI, Eldora UI, Animata, Aceternity UI, React Bits | Ideas only | Copy-in components that pull in extra animation stacks per component. Aether uses Motion directly for the few effects it needs (shimmer, spotlight, animated borders), which keeps one animation library. |
| Uiverse | Ideas only | A gallery of CSS snippets under MIT; some button and toggle styles inspired Studio's button styles. No code copied. |
| liquid-glass-js | Not used | Not published on npm and loaded from a CDN, which a browser's privileged UI should not do. Replaced by `backdrop-filter` plus an SVG `feDisplacementMap` refraction layer (`.glass`, `.rim`). |
| ShaderGradient | Not used | Depends on three.js / react-three-fiber (large) and needs WebGL. Replaced by a small WebGL gradient (`src/renderer/common/LiquidBackground.tsx`) with a CSS gradient fallback when WebGL is unavailable. |
| Liquid Logo | Not used | Same reason; the About page logo is a small WebGL shader with a static fallback. |
| Ruflo | Not installed | It installs agent hooks into the developer's tooling, which is outside what a browser project should change. |
| Motion | Used | MIT, tree-shakeable, works with React 19. |
| Lucide | Used | ISC, icons are tree-shaken. |
| Zustand | Used | MIT, tiny state store for the UI and internal pages. |
| SQLite | Used via `node:sqlite` | Built into Node 24 inside Electron 45, so there is no native module to rebuild for each platform and architecture. |
| electron-updater | Used | MIT, the standard updater for electron-builder. Only runs on request. |
| zod | Used | MIT, validates settings, imports and IPC payloads. |

## AI chat (stage 4)

Added to render answers from a model. All of them are bundled into the internal pages and the
side panel; none load anything from the network at run time. The renderer is split into its own
chunk (`Markdown-*.js`, about 1.4 MB) that loads with the first answer, so it does not slow the
browser's start.

| Library | Version | Licence | Why |
| --- | --- | --- | --- |
| react-markdown | 10.1.0 | MIT | Turns Markdown into React elements without `dangerouslySetInnerHTML`; raw HTML in an answer is shown as text. |
| remark-gfm | 4.0.1 | MIT | Tables, task lists, strikethrough and autolinks. |
| remark-math + rehype-katex | 6.0.0 / 7.0.1 | MIT | `$…$` and `$$…$$` formulas. Rendered with `trust: false` and `throwOnError: false`. |
| katex | 0.19.1 | MIT (fonts SIL OFL 1.1) | Formula layout. Forced to 0.19.1 with an `overrides` entry because rehype-katex 7.0.1 pulls in 0.16.x, which has advisory GHSA-238p-pmpm-9mq7. |
| rehype-highlight (lowlight, highlight.js) | 7.0.2 (3.3.0, 11.11.2) | MIT (highlight.js BSD-3-Clause) | Code highlighting with the "common" language set, coloured from the theme's own variables. Language detection is off, which keeps long answers fast. |

## Reader mode (stage 5)

| Library | Version | Licence | Why |
| --- | --- | --- | --- |
| @mozilla/readability | 0.6.0 | Apache-2.0 | Finds the main article on a page (the same code as Firefox Reader View). Its source is bundled as text into the main process build, with its licence header, and runs inside the page's isolated world on a copy of the document. It is a dev dependency because nothing loads it at run time in Node. |

The reader never inserts page HTML: the script returns a tree of allowed elements, the main
process checks it again (`cleanNodes` in `src/shared/reader.ts`) and the reader page renders it
as React elements. Search uses the browser's CSS Custom Highlight API, so no library is needed.
