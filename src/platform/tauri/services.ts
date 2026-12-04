import { invoke } from '@tauri-apps/api/core';
import { getCurrentWebview } from '@tauri-apps/api/webview';
import { save } from '@tauri-apps/plugin-dialog';
import { openUrl } from '@tauri-apps/plugin-opener';
import type { PlatformServices } from '../../ui/services';

/** Desktop shell services: files dropped from Explorer, saving exports, opening links outside the app. */
export function createTauriServices(): PlatformServices {
  return {
    onFileDrop(cb, hover) {
      let stop: (() => void) | undefined;
      let cancelled = false;
      void getCurrentWebview()
        .onDragDropEvent((e) => {
          const p = e.payload;
          if (p.type === 'drop') cb(p.paths);
          else if (p.type === 'enter' || p.type === 'over') hover?.(true);
          else hover?.(false);
        })
        .then((unlisten) => {
          if (cancelled) unlisten();
          else stop = unlisten;
        });
      return () => {
        cancelled = true;
        stop?.();
      };
    },
    async saveFile(bytes, defaultName) {
      const forced = await invoke<string | null>('export_path_override');
      const path = forced ?? (await save({ defaultPath: defaultName, filters: [{ name: 'PNG image', extensions: ['png'] }] }));
      if (!path) return null;
      await invoke('fs_write_bytes', bytes, { headers: { 'x-path': encodeURIComponent(path) } });
      return path;
    },
    openExternal(url) {
      return /^https?:\/\//i.test(url) ? openUrl(url) : Promise.resolve();
    },
    openMedia(url) {
      return invoke('media_open', { url });
    },
  };
}
