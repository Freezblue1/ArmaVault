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
  /** After the app restarted itself (restore, move): connects to the new process on the same port. */
  reconnect(): Promise<AppHandle>;
  close(): Promise<void>;
};

/** The app process whose WebView listens on `port` (the WebView's parent). */
function appPidOnPort(port: number): number | undefined {
  const ps = spawnSync('powershell', ['-NoProfile', '-Command',
    `$w = (Get-NetTCPConnection -LocalPort ${port} -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1).OwningProcess; `
    + `if ($w) { (Get-CimInstance Win32_Process -Filter "ProcessId=$w").ParentProcessId }`], { encoding: 'utf8' });
  const pid = Number(ps.stdout.trim());
  return Number.isInteger(pid) && pid > 0 ? pid : undefined;
}

async function connect(port: number) {
  // Retries the whole attach: right after a restart the old WebView may still answer, then go away.
  return waitFor('app page', async () => {
    const res = await fetch(`http://127.0.0.1:${port}/json/version`);
    if (!res.ok) return undefined;
    const browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
    for (let i = 0; i < 20 && browser.isConnected(); i++) {
      for (const p of browser.contexts().flatMap((c) => c.pages())) {
        if (p.url().startsWith('devtools://')) continue;
        if (await p.getByTestId('new-card-button').count().catch(() => 0)) return { browser, page: p };
      }
      await new Promise((r) => setTimeout(r, 500));
    }
    await browser.close().catch(() => undefined);
    return undefined;
  }, 90_000);
}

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
    const first = await connect(port);
    browser = first.browser;

    // A restart started by the app itself runs in a new process we didn't spawn: found by its port.
    const handleFor = (b: Browser, page: Page, own: ChildProcess | null): AppHandle => {
      const close = async () => {
        const ownAlive = own !== null && own.exitCode === null;
        const pid = ownAlive ? own.pid : appPidOnPort(port);
        // Ask the window to close (WM_CLOSE) so the app can save pending edits, then make sure it is gone.
        if (pid) spawnSync('taskkill', ['/PID', String(pid), '/T'], { stdio: 'ignore' });
        const gone = ownAlive
          ? exited(own).then(() => true)
          : waitFor('app exit', () => Promise.resolve(appPidOnPort(port) ? undefined : true), 15_000).then(() => true, () => false);
        const done = await Promise.race([gone, new Promise<boolean>((r) => setTimeout(() => r(false), 15_000))]);
        if (!done && pid) spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore' });
        if (ownAlive) await exited(own);
        else await waitFor('app exit', () => Promise.resolve(appPidOnPort(port) ? undefined : true), 15_000).catch(() => undefined);
        await b.close().catch(() => undefined);
      };
      return {
        page,
        libraryDir,
        close,
        restart: async () => {
          await close();
          return launchApp({ ...opts, libraryDir, appData });
        },
        reconnect: async () => {
          // The old WebView goes away with the old process; only then is the port the new app's.
          await waitFor('the old app to go', () => Promise.resolve(b.isConnected() ? undefined : true), 60_000);
          await b.close().catch(() => undefined);
          if (own) await exited(own);
          const next = await connect(port);
          return handleFor(next.browser, next.page, null);
        },
      };
    };
    return handleFor(first.browser, first.page, proc);
  } catch (err) {
    await browser?.close().catch(() => undefined);
    spawnSync('taskkill', ['/PID', String(proc.pid), '/T', '/F'], { stdio: 'ignore' });
    throw err;
  }
}
