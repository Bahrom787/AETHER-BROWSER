import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const dir = (path: string) => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig({
  resolve: {
    alias: [
      { find: /^@shared\/(.*)$/, replacement: `${dir('./src/shared/')}$1` },
      { find: /^@common\/(.*)$/, replacement: `${dir('./src/renderer/common/')}$1` },
    ],
  },
  test: {
    include: ['tests/unit/**/*.test.ts'],
    environment: 'node',
  },
});
