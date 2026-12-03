import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    projects: [
      { test: { name: 'jadro', include: ['testy/jadro/**/*.test.ts'], environment: 'node' } },
      { test: { name: 'simulace', include: ['testy/simulace/**/*.test.ts', 'testy/reference/**/*.test.ts', 'testy/sluzby/**/*.test.ts'], environment: 'node', testTimeout: 60000, hookTimeout: 60000, fileParallelism: false } },
    ],
  },
});
