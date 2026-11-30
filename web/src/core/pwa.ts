import { registerSW } from 'virtual:pwa-register';
import { useStore } from './store/store';

/** Registers the service worker (production only). A new version is announced, never forced mid-edit. */
export function setupPwa(): void {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  const updateServiceWorker = registerSW({
    onNeedRefresh() {
      useStore.setState({ updateApp: () => void updateServiceWorker(true) });
    },
  });
}
