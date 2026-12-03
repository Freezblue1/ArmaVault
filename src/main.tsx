import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/public-sans';
import '@fontsource-variable/big-shoulders-stencil-display';
import './ui/styles.css';
import { App } from './ui/App';
import { pendingSaves } from './ui/pending-saves';
import { bootstrap } from './core/bootstrap';
import { createTauriPlatform } from './platform/tauri/platform';
import { installCloseGuard } from './platform/tauri/close-guard';
import { createTauriServices } from './platform/tauri/services';

const root = createRoot(document.getElementById('root')!);

window.addEventListener('beforeunload', () => {
  void pendingSaves.flush();
});

async function start() {
  try {
    await installCloseGuard(() => pendingSaves.flush());
    const repos = await bootstrap(await createTauriPlatform());
    root.render(
      <StrictMode>
        <App repos={repos} services={createTauriServices()} />
      </StrictMode>,
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    root.render(
      <div className="startup-error" role="alert">
        <h1>Armory Codex could not open your library</h1>
        <p>{message}</p>
        <p>Your data has not been changed. Close the app and try again; if this keeps happening, the daily copies in the library’s snapshots folder hold your recent data.</p>
      </div>,
    );
  }
}

void start();
