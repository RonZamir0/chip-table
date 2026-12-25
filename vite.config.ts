import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Relative URLs, so the same build works at a domain root or any subpath.
  base: './',
  build: { target: 'safari16' },
  test: { include: ['tests/**/*.test.ts'] },
});
