import type { App } from './ui/app.ts';

function ask(worker: ServiceWorker, question: 'verify' | 'use-latest'): Promise<boolean> {
  return new Promise((resolve) => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = (e) => resolve(e.data === true);
    worker.postMessage(question, [port2]);
  });
}

let updating = false;

/** Moves to a downloaded update, if there is one. Only call this when no game is in progress. */
export async function updateNow(): Promise<void> {
  const worker = navigator.serviceWorker?.controller;
  if (!worker || updating) return;
  updating = true;
  if (await ask(worker, 'use-latest')) location.reload();
  updating = false;
}

/** Stores the app on the device, and reports "ready" only after checking every stored file. */
export async function startOffline(app: App): Promise<void> {
  if (!('serviceWorker' in navigator)) return;
  app.setOffline('checking');
  const check = async () => {
    const worker = navigator.serviceWorker.controller;
    if (worker) app.setOffline((await ask(worker, 'verify')) ? 'ready' : 'failed');
  };
  // A new worker has taken over: the first ever, or a downloaded update.
  // An update waits for the next New game or launch, so it never interrupts anyone.
  navigator.serviceWorker.addEventListener('controllerchange', () => void check());
  // Ask the device not to clear the saved game when space runs low.
  void navigator.storage?.persist?.().catch(() => false);
  if (navigator.serviceWorker.controller) {
    await check();
    if (!app.isInProgress()) await updateNow();
  }
  try {
    const registration = await navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' });
    const installing = registration.installing;
    installing?.addEventListener('statechange', () => {
      if (installing.state === 'redundant' && !navigator.serviceWorker.controller) app.setOffline('failed');
    });
  } catch {
    // Offline already, which is fine if this device has the app stored.
    if (!navigator.serviceWorker.controller) app.setOffline('failed');
  }
}
