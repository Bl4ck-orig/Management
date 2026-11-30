import { startApp } from './core/start';
import { ManagementApp } from './ManagementApp';

// Browser only: no service worker (see vite.config.ts).
startApp('management', <ManagementApp />, { pwa: false });
