import './styles.css';
import { startOffline, updateNow } from './offline.ts';
import { openStore } from './storage.ts';
import { startApp } from './ui/app.ts';

// Safari ignores user-scalable=no, so pinch zoom has to be stopped here.
for (const type of ['gesturestart', 'gesturechange', 'dblclick']) {
  document.addEventListener(type, (e) => e.preventDefault(), { passive: false });
}
document.addEventListener('contextmenu', (e) => e.preventDefault());

const app = startApp(document.querySelector<HTMLElement>('#app')!, openStore(localStorage), () => void updateNow());
if (import.meta.env.PROD) void startOffline(app);
