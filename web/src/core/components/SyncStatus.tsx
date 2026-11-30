import { useEffect, useState } from 'react';
import { useStore } from '../store/store';

/** Silent while everything is saved. Speaks up only when offline or when saving takes a while. */
export function SyncStatus() {
  const online = useStore((s) => s.online);
  const pendingCount = useStore((s) => s.pending.length);
  const hasPending = pendingCount > 0;
  const [slow, setSlow] = useState(false);

  useEffect(() => {
    if (!hasPending) {
      setSlow(false);
      return;
    }
    const timer = setTimeout(() => setSlow(true), 1500);
    return () => clearTimeout(timer);
  }, [hasPending]);

  if (!online) {
    return (
      <span className="sync-status is-offline" role="status" title="Änderungen werden gespeichert, sobald der Server wieder erreichbar ist.">
        Offline{hasPending && ` · ${pendingCount}`}
      </span>
    );
  }
  if (hasPending && slow) {
    return (
      <span className="sync-status" role="status">
        Speichert …
      </span>
    );
  }
  return null;
}
