import { startOfflineSynchronization } from "./sync";
import { registerSW } from 'virtual:pwa-register';
import { reloadWhenIdle } from "./reloadGuard";

export function registerServiceWorker(): void {
  if ("serviceWorker" in navigator) {
    window.addEventListener("load", () => {
      // registerType 'autoUpdate' (vite.config.ts): la versión nueva se activa sola.
      registerSW({ immediate: true, onNeedReload: () => reloadWhenIdle() });
    });
  }

  startOfflineSynchronization();
}
