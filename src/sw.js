// @ts-check
/// <reference lib="webworker" />
/**
 * Offline support. build/service-worker.ts fills in VERSION and FILES and writes this to dist/sw.js.
 *
 * Each version's files live in their own cache. A pointer says which version is being served, and
 * only the page moves it, when no game is in progress. So a new version can download and install at
 * any time, even across force quits, without changing the app mid-game.
 */
const VERSION = '__VERSION__';
/** @type {[path: string, sha256: string][]} */
const FILES = /** @type {any} */ ('__FILES__');

const sw = /** @type {ServiceWorkerGlobalScope} */ (/** @type {unknown} */ (self));
const PREFIX = `chip-table:${sw.registration.scope}:`;
const POINTER = `${PREFIX}pointer`;
const POINTER_KEY = new URL('__serving__', sw.registration.scope).href;
const MANIFEST_KEY = new URL('__files__', sw.registration.scope).href;
/** @param {string} path */
const url = (path) => new URL(path, sw.registration.scope).href;
/** @param {string} version */
const cacheName = (version) => `${PREFIX}${version}`;

/** @param {ArrayBuffer} body */
async function sha256(body) {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', body));
  return [...digest].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** @returns {Promise<string>} */
async function servingVersion() {
  const pointer = await (await caches.open(POINTER)).match(POINTER_KEY);
  const version = pointer ? await pointer.text() : VERSION;
  return (await isInstalled(version)) ? version : VERSION;
}

/** @param {string} version */
async function serve(version) {
  await (await caches.open(POINTER)).put(POINTER_KEY, new Response(version));
}

/**
 * True if this version's files were stored. The list is written last, so it marks a finished install.
 * @param {string} version
 */
async function isInstalled(version) {
  const name = cacheName(version);
  return (await caches.has(name)) && (await (await caches.open(name)).match(MANIFEST_KEY)) !== undefined;
}

/** Downloads every file, and refuses the whole version if any of them is not exactly what was built. */
async function install() {
  const files = await Promise.all(FILES.map(async ([path, hash]) => {
    const response = await fetch(url(path), { cache: 'no-store' });
    const body = await response.arrayBuffer();
    if (!response.ok || (await sha256(body)) !== hash) throw new Error(`Bad download: ${path}`);
    const type = response.headers.get('content-type') ?? 'application/octet-stream';
    return { path, body, type };
  }));
  const cache = await caches.open(cacheName(VERSION));
  await Promise.all(files.map(({ path, body, type }) =>
    cache.put(url(path), new Response(body, { headers: { 'content-type': type } }))));
  await cache.put(MANIFEST_KEY, new Response(JSON.stringify(FILES)));
}

/** True only if every file of the version being served is stored and intact. */
async function verify() {
  const cache = await caches.open(cacheName(await servingVersion()));
  const manifest = await cache.match(MANIFEST_KEY);
  if (!manifest) return false;
  /** @type {[string, string][]} */
  const files = await manifest.json();
  const results = await Promise.all(files.map(async ([path, hash]) => {
    const response = await cache.match(url(path));
    return response !== undefined && (await sha256(await response.arrayBuffer())) === hash;
  }));
  return results.every(Boolean);
}

/** Checks the stored files, and downloads them again if any are missing or damaged. */
async function verifyOrRepair() {
  if (await verify()) return true;
  if ((await servingVersion()) !== VERSION) return false;
  await install();
  return verify();
}

/** Switches to this worker's version. Returns true if that changed anything. */
async function useLatest() {
  const before = await servingVersion();
  // Already current. Other storage may belong to a newer version that is still installing.
  if (before === VERSION) return false;
  if (!(await isInstalled(VERSION))) {
    // The files are gone. Fetch them again, but switch next time: a game may start meanwhile.
    await install();
    return false;
  }
  await serve(VERSION);
  for (const name of await caches.keys()) {
    if (name.startsWith(PREFIX) && name !== POINTER && name !== cacheName(VERSION)) await caches.delete(name);
  }
  return true;
}

sw.addEventListener('install', (event) => {
  // Taking over at once is safe: the pointer, not the worker, decides which version is served.
  event.waitUntil(install().then(() => sw.skipWaiting()));
});

sw.addEventListener('activate', (event) => {
  event.waitUntil(servingVersion().then(serve).then(() => sw.clients.claim()));
});

sw.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || !request.url.startsWith(sw.registration.scope)) return;
  event.respondWith((async () => {
    const cache = await caches.open(cacheName(await servingVersion()));
    const key = request.mode === 'navigate' ? url('index.html') : request.url;
    return (await cache.match(key, { ignoreSearch: true })) ?? fetch(request);
  })());
});

sw.addEventListener('message', (event) => {
  const reply = event.ports[0];
  if (!reply) return;
  const task = event.data === 'verify' ? verifyOrRepair() : event.data === 'use-latest' ? useLatest() : Promise.resolve(false);
  event.waitUntil(task.catch(() => false).then((result) => reply.postMessage(result)));
});
