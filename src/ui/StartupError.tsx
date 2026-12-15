import { useEffect, useState } from 'react';
import type { LibraryHost } from '../core/library/host';

/**
 * Shown when the library won't open at start. When the app was pointed at another library (a
 * restore or a move) and the one before it is still there, it offers to go back to that one.
 */
export function StartupError({ message, host }: { message: string; host: LibraryHost | null }) {
  const [back, setBack] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);

  useEffect(() => {
    if (!host) return;
    host.previous()
      .then((list) => setBack([...list].reverse().find((p) => p.exists)?.path ?? null))
      .catch(() => setBack(null));
  }, [host]);

  return (
    <div className="startup-error" role="alert">
      <h1>Armory Codex could not open your library</h1>
      <p>{message}</p>
      <p>Your data has not been changed. Close the app and try again; if this keeps happening, the daily copies in the library’s snapshots folder hold your recent data.</p>
      {host && back && (
        <p>
          <button type="button" className="btn btn-primary" onClick={() => {
            host.switchLibrary(back).catch((e: unknown) => setFailed(e instanceof Error ? e.message : String(e)));
          }}>
            Go back to {back}
          </button>
        </p>
      )}
      {failed && <p className="field-error">{failed}</p>}
    </div>
  );
}
