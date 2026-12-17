import { resolve } from 'node:path';
import { defineConfig } from 'electron-vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import type { Plugin } from 'vite';

const alias = {
  '@shared': resolve(__dirname, 'src/shared'),
  '@common': resolve(__dirname, 'src/renderer/common'),
};

/**
 * Strict Content Security Policy for the privileged UI. It is injected only in production
 * builds because the Vite dev server needs an inline React Refresh preamble and a websocket.
 */
function contentSecurityPolicy(): Plugin {
  const csp = [
    "default-src 'none'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https: http: aether:",
    "media-src 'self' blob: aether:",
    "font-src 'self' data:",
    "connect-src 'self' aether:",
    "worker-src 'self' blob:",
    "frame-src 'none'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
  ].join('; ');
  return {
    name: 'aether-csp',
    apply: 'build',
    transformIndexHtml(html) {
      return html.replace(
        '<head>',
        `<head>\n    <meta http-equiv="Content-Security-Policy" content="${csp}" />`,
      );
    },
  };
}

export default defineConfig({
  main: {
    resolve: { alias },
    build: {
      // Readability's source is bundled as text (it runs inside pages, not in Node), so it
      // must not be left as a runtime import like other dependencies.
      externalizeDeps: { exclude: ['@mozilla/readability'] },
      rolldownOptions: {
        input: { index: resolve(__dirname, 'src/main/index.ts') },
      },
    },
  },
  preload: {
    resolve: { alias },
    build: {
      externalizeDeps: false,
      isolatedEntries: true,
      rolldownOptions: {
        input: {
          ui: resolve(__dirname, 'src/preload/ui.ts'),
          internal: resolve(__dirname, 'src/preload/internal.ts'),
        },
        output: { format: 'cjs', entryFileNames: '[name].cjs' },
      },
    },
  },
  renderer: {
    root: resolve(__dirname, 'src/renderer'),
    resolve: { alias },
    plugins: [react(), tailwindcss(), contentSecurityPolicy()],
    build: {
      rolldownOptions: {
        input: {
          index: resolve(__dirname, 'src/renderer/index.html'),
          internal: resolve(__dirname, 'src/renderer/internal.html'),
        },
      },
    },
  },
});
