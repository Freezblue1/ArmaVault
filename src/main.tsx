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
import { TauriLibraryHost } from './platform/tauri/tauri-library-host';
import { StartupError } from './ui/StartupError';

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
    root.render(<StartupError message={message} host={new TauriLibraryHost()} />);
  }
}

void start();
