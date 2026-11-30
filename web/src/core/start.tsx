import { StrictMode, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
// Fonts are bundled (no Google Fonts request): works offline and avoids sending visitor IPs to Google.
import '@fontsource/inter/latin-400.css';
import '@fontsource/inter/latin-600.css';
import '@fontsource/inter/latin-700.css';
import '@fontsource/crimson-text/latin-400.css';
import '@fontsource/crimson-text/latin-400-italic.css';
import '@fontsource/crimson-text/latin-700.css';
import './styles/app.css';
import { ChangePasswordScreen } from './components/ChangePassword';
import { Splash } from './components/common';
import { LoginPage } from './components/LoginPage';
import { configureApp, type AppKind } from './lib/hosts';
import { setupPwa } from './pwa';
import { useStore } from './store/store';
import { boot } from './store/sync';

export interface StartOptions {
  /** Register the service worker (installable, opens offline). Default: yes. */
  pwa?: boolean;
  /** Runs before anything else; return true when the page is leaving (e.g. a redirect). */
  beforeStart?: () => boolean;
}

/**
 * Starts one of the apps: remembers which one it is, restores the offline copy, checks the login and syncs.
 * Until someone is signed in (with an own password) every app shows the same login and password pages.
 */
export function startApp(kind: AppKind, app: ReactNode, options: StartOptions = {}): void {
  configureApp(kind);
  if (options.beforeStart?.()) return;

  void boot();
  if (options.pwa !== false) setupPwa();

  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <SignedIn>{app}</SignedIn>
    </StrictMode>,
  );
}

/** Shows the app only to a signed-in person; otherwise the login, a start-password change or the splash screen. */
function SignedIn({ children }: { children: ReactNode }) {
  const auth = useStore((s) => s.auth);
  const hydrated = useStore((s) => s.hydrated);
  const bootError = useStore((s) => s.bootError);
  const mustChangePassword = useStore((s) => s.me?.mustChangePassword === true);

  if (bootError) return <Splash message={bootError} onRetry={() => void boot()} />;
  if (auth === 'anonymous') return <LoginPage />;
  // With cached data we render right away and verify the session in the background.
  if (auth === 'unknown' && !hydrated) return <Splash />;
  if (mustChangePassword) return <ChangePasswordScreen />;
  return children;
}
