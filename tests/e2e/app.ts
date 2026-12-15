import { chromium, type Browser, type Page } from '@playwright/test';
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { mkdirSync, mkdtempSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const EXE = resolve('src-tauri/target/debug/armory-codex.exe');

export type AppHandle = {
  page: Page;
  libraryDir: string;
  restart(): Promise<AppHandle>;
  close(): Promise<void>;
};

function freePort(): Promise<number> {
  return new Promise((ok, fail) => {
    const srv = createServer();
    srv.once('error', fail);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      srv.close(() => (typeof addr === 'object' && addr ? ok(addr.port) : fail(new Error('no port'))));
    });
  });
}

async function waitFor<T>(what: string, fn: () => Promise<T | undefined>, timeoutMs = 60_000): Promise<T> {
  const end = Date.now() + timeoutMs;
  let lastErr: unknown;
  while (Date.now() < end) {
    try {
      const v = await fn();
      if (v !== undefined) return v;
    } catch (err) {
      lastErr = err;
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Timed out waiting for ${what}${lastErr instanceof Error ? `: ${lastErr.message}` : ''}`);
}

function exited(proc: ChildProcess): Promise<void> {
  return proc.exitCode !== null ? Promise.resolve() : new Promise((r) => proc.once('exit', () => r()));
}

export type LaunchOptions = {
  libraryDir?: string;
  /** Replaces the save dialog for PNG exports. */
  exportPath?: string;
  /** A folder of saved Wikipedia responses (index.json); the debug app then answers web_get from it only. */
  webFixtures?: string;
  /** Per-PC settings folder (library-location.json); defaults to `<root>/appdata`, never the real one. */
  appData?: string;
  /** Paths the save / open / folder dialogs answer with. */
  pickSave?: string;
  pickOpen?: string;
  pickFolder?: string;
};

/**
 * Starts the debug app with its own library folder, settings folder and WebView2 profile, then
 * connects Playwright over the DevTools protocol.
 */
export async function launchApp(opts: LaunchOptions = {}): Promise<AppHandle> {
  const root = opts.libraryDir ? resolve(opts.libraryDir, '..') : mkdtempSync(join(tmpdir(), 'armory-e2e-'));
  const libraryDir = opts.libraryDir ?? join(root, 'library');
  const appData = opts.appData ?? join(root, 'appdata');
  const webviewDir = join(root, 'webview');
  mkdirSync(libraryDir, { recursive: true });
  const port = await freePort();
  const proc = spawn(EXE, [], {
    env: {
      ...process.env,
      ARMORY_LIBRARY_DIR: libraryDir,
      ARMORY_APPDATA_DIR: appData,
      ...(opts.exportPath ? { ARMORY_EXPORT_PATH: opts.exportPath } : {}),
      ...(opts.pickSave ? { ARMORY_PICK_SAVE: opts.pickSave } : {}),
      ...(opts.pickOpen ? { ARMORY_PICK_OPEN: opts.pickOpen } : {}),
      ...(opts.pickFolder ? { ARMORY_PICK_FOLDER: opts.pickFolder } : {}),
      ...(opts.webFixtures ? { ARMORY_WEB_FIXTURES: opts.webFixtures } : {}),
      WEBVIEW2_USER_DATA_FOLDER: webviewDir,
      WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port}`,
    },
    stdio: 'ignore',
  });

  let browser: Browser | undefined;
  try {
    await waitFor('DevTools endpoint', async () => {
      const res = await fetch(`http://127.0.0.1:${port}/json/version`);
      return res.ok ? true : undefined;
    });
    browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
    const b = browser;
    const page = await waitFor('app page', () => {
      const pages = b.contexts().flatMap((c) => c.pages());
      return Promise.resolve(pages.find((p) => !p.url().startsWith('devtools://')));
    });
    await page.waitForSelector('[data-testid="new-card-button"]', { timeout: 60_000 });

    const close = async () => {
      // Ask the window to close (WM_CLOSE) so the app can save pending edits, then make sure it is gone.
      spawnSync('taskkill', ['/PID', String(proc.pid), '/T'], { stdio: 'ignore' });
      const done = await Promise.race([exited(proc).then(() => true), new Promise<boolean>((r) => setTimeout(() => r(false), 15_000))]);
      if (!done) spawnSync('taskkill', ['/PID', String(proc.pid), '/T', '/F'], { stdio: 'ignore' });
      await exited(proc);
      await b.close().catch(() => undefined);
    };
    const handle: AppHandle = {
      page,
      libraryDir,
      close,
      restart: async () => {
        await close();
        return launchApp({ ...opts, libraryDir, appData });
      },
    };
    return handle;
  } catch (err) {
    await browser?.close().catch(() => undefined);
    spawnSync('taskkill', ['/PID', String(proc.pid), '/T', '/F'], { stdio: 'ignore' });
    throw err;
  }
}
