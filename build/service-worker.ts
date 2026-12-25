/** Writes dist/sw.js with the exact list of built files and their hashes. */
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import type { Plugin } from 'vite';

export function writeServiceWorker(dist: string): void {
  const files = readdirSync(dist, { recursive: true, withFileTypes: true })
    .filter((f) => f.isFile() && f.name !== 'sw.js' && !f.name.startsWith('.'))
    .map((f) => join(f.parentPath, f.name))
    .map((path) => [
      relative(dist, path).split(sep).join('/'),
      createHash('sha256').update(readFileSync(path)).digest('hex'),
    ] as const)
    .sort(([a], [b]) => (a < b ? -1 : 1));
  const source = readFileSync(join(import.meta.dirname, '../src/sw.js'), 'utf8');
  const version = createHash('sha256').update(JSON.stringify(files)).update(source).digest('hex').slice(0, 12);
  writeFileSync(join(dist, 'sw.js'), source.replace("'__FILES__'", JSON.stringify(files)).replace('__VERSION__', version));
}

export function serviceWorker(): Plugin {
  let dist = 'dist';
  return {
    name: 'chip-table-service-worker',
    apply: 'build',
    configResolved(config) { dist = config.build.outDir; },
    closeBundle: { order: 'post', sequential: true, handler() { writeServiceWorker(dist); } },
  };
}
