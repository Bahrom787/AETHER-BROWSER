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
