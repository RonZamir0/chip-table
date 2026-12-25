import { defineConfig } from 'vitest/config';
import { serviceWorker } from './build/service-worker.ts';

export default defineConfig({
  // Relative URLs, so the same build works at a domain root or any subpath.
  base: './',
  plugins: [serviceWorker()],
  build: { target: 'safari16' },
  test: { include: ['tests/**/*.test.ts'] },
});
