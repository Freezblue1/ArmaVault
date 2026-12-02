import { listen } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';

/**
 * When the window is asked to close, runs `beforeClose` (saving pending edits) and then closes
 * the window. The Rust side closes it anyway after a short grace period.
 */
export async function installCloseGuard(beforeClose: () => Promise<void>): Promise<void> {
  await listen('close-requested', () => {
    void (async () => {
      try {
        await beforeClose();
      } finally {
        await getCurrentWindow().destroy();
      }
    })();
  });
}
