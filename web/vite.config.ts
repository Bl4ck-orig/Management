import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    react(),
    // Management is for the browser only – nothing to install, no offline copy. The plugin only ships a service
    // worker that removes itself (and its caches): the Management used to be part of the Taskboard app, whose
    // service worker may still be registered on management.code-black.net.
    VitePWA({
      selfDestroying: true,
      injectRegister: false,
      manifest: false,
    }),
  ],
  server: {
    // Taskboard 5173, Kalender 5174, Management 5175 – the server (Taskboard repo) runs on 5080.
    port: 5175,
    strictPort: true,
    proxy: {
      '/api': { target: 'http://localhost:5080' },
    },
  },
  build: {
    // The server (Taskboard repo, platform/Platform.Host) serves each app from its own folder, chosen by host name.
    outDir: '../../Taskboard/platform/Platform.Host/wwwroot/management',
    emptyOutDir: true,
  },
});
