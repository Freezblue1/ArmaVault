import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { isSyncedPath, type BackupEvery, type LibraryConfig, type RestoreCheck } from '../../core/repo';
import { useRepos } from '../repo-context';
import { pendingSaves } from '../pending-saves';
import { useToast } from '../card/UndoToast';

export const libraryKeys = { all: ['library-host'] as const };

export function formatDay(iso: string): string {
  return new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} bytes`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let v = n / 1024;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v >= 100 ? Math.round(v) : v.toFixed(1)} ${units[i]}`;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const lowerFirst = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
const EVERY: [BackupEvery, string][] = [['day', 'Daily'], ['week', 'Weekly'], ['month', 'Monthly']];
const KEEP = [2, 4, 8, 12];
const SYNC_WARNING = 'Cloud sync can corrupt a library while the app is writing to it. Keep the library on this PC and send automatic backups to this folder instead.';

type Job = { label: string; done: number; total: number; cancel: () => void; blocking: boolean };

/** Shows a failed automatic backup or a missing moved library once at start (per failure). */
export function StartupNotices() {
  const repos = useRepos();
  const toast = useToast();
  const navigate = useNavigate();
  const ran = useRef(false);
  useEffect(() => {
    const host = repos.libraryOps.host;
    if (!host || ran.current) return;
    ran.current = true;
    void (async () => {
      const [cfg, info] = await Promise.all([host.config(), host.info()]);
      const open = { actionLabel: 'Open Settings', actionTestId: 'notice-open-settings', onAction: () => void navigate('/settings') };
      if (info.movedMissing) {
        toast.show({ message: 'Your library was moved to a folder that isn’t available.', ...open });
        return;
      }
      const err = cfg.backup.lastError;
      if (err && localStorage.getItem('armory.backupErrorShown') !== err.at) {
        localStorage.setItem('armory.backupErrorShown', err.at);
        toast.show({ message: `Automatic backup failed: ${err.message}`, ...open });
      }
    })().catch(() => undefined);
  }, [repos, toast, navigate]);
  return null;
}

export function LibrarySection() {
  const repos = useRepos();
  const host = repos.libraryOps.host;
  const client = useQueryClient();
  const info = useQuery({ queryKey: [...libraryKeys.all, 'info'], queryFn: () => host!.info(), enabled: Boolean(host) }).data;
  const cfgQuery = useQuery({ queryKey: [...libraryKeys.all, 'config'], queryFn: () => host!.config(), enabled: Boolean(host) });
  const cfg = cfgQuery.data;
  const previous = useQuery({ queryKey: [...libraryKeys.all, 'previous'], queryFn: () => host!.previous(), enabled: Boolean(host) }).data ?? [];
  const last = useQuery({ queryKey: [...libraryKeys.all, 'last'], queryFn: () => repos.backup.lastBackup() });
  const trash = useQuery({ queryKey: ['trash', 'size'], queryFn: () => repos.trash.size() }).data;

  const [job, setJob] = useState<Job | null>(null);
  const [done, setDone] = useState<{ text: string; path: string } | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [restore, setRestore] = useState<{ path: string; check: RestoreCheck; missing?: number } | null>(null);
  const [moveTo, setMoveTo] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<number | null>(null);

  if (!host) {
    return (
      <section className="settings-section" aria-labelledby="library-title">
        <h2 id="library-title">Library &amp; backup</h2>
        <p>Backups and moving the library are available in the desktop app.</p>
      </section>
    );
  }

  const refresh = () => client.invalidateQueries({ queryKey: libraryKeys.all });
  const setConfig = (c: LibraryConfig) => client.setQueryData([...libraryKeys.all, 'config'], c);
  /** Backups run beside the app; restore and move block it, since they end in a restart. */
  const progress = (label: string, cancel: () => void, blocking: boolean) => {
    setJob({ label, done: 0, total: 0, cancel, blocking });
    return (d: number, t: number) => setJob({ label, done: d, total: t, cancel, blocking });
  };

  const backupNow = async () => {
    setDone(null);
    setNote(null);
    // The edit still being typed goes into the backup too.
    await pendingSaves.flush();
    try {
      const r = await repos.backup.backupNow(progress('Backing up', () => repos.backup.cancel(), false));
      if (r) {
        const { manifest: m } = r;
        setDone({
          text: `Backed up ${plural(m.cards, 'card')} and ${plural(m.pictures, 'picture')} (${formatBytes(m.mediaBytes)}) to ${r.path}.`
            + (r.missing ? ` ${plural(r.missing, 'picture')} had no file and ${r.missing === 1 ? 'was' : 'were'} left out.` : ''),
          path: r.path,
        });
      }
    } catch (e) {
      setNote(message(e) === 'Cancelled' ? 'Backup cancelled.' : `The backup didn’t finish: ${message(e)}`);
    } finally {
      setJob(null);
      void last.refetch();
    }
  };

  const toggleAuto = async (on: boolean) => {
    if (!on) return setConfig(await host.setBackupFolder(null));
    const folder = await host.pickFolder();
    if (folder) setConfig(await host.setBackupFolder(folder));
  };
  const changeFolder = async () => {
    const folder = await host.pickFolder();
    if (folder) setConfig(await host.setBackupFolder(folder));
  };
  const schedule = async (every: BackupEvery, keep: number) => setConfig(await host.setBackup(every, keep));

  const startRestore = async () => {
    setNote(null);
    const path = await host.pickOpen('zip');
    if (!path) return;
    setRestore({ path, check: await repos.libraryOps.inspectRestore(path) });
  };
  const confirmRestore = async () => {
    if (!restore) return;
    await pendingSaves.flush();
    try {
      const r = await repos.libraryOps.restore(restore.path, progress('Restoring', () => repos.libraryOps.cancel(), true), { acceptMissing: restore.missing !== undefined });
      if (r === 'switched') setNote('Restarting with the restored library…');
      else setRestore({ ...restore, missing: r.missing });
    } catch (e) {
      setRestore({ ...restore, check: { ok: false, reason: 'damaged', message: message(e) } });
    } finally {
      setJob(null);
    }
  };

  const startMove = async () => {
    setNote(null);
    const dest = await host.pickFolder();
    if (!dest) return;
    if (isSyncedPath(dest)) setMoveTo(dest);
    else await move(dest);
  };
  const move = async (dest: string) => {
    setMoveTo(null);
    await pendingSaves.flush();
    try {
      await repos.libraryOps.moveLibrary(dest, progress('Moving the library', () => repos.libraryOps.cancel(), true));
      setNote('Restarting with the moved library…');
    } catch (e) {
      setNote(message(e) === 'Cancelled' ? 'Move cancelled. Your library stays where it is.' : message(e));
    } finally {
      setJob(null);
    }
  };

  const locate = async () => {
    setNote(null);
    const dir = await host.pickFolder();
    if (!dir) return;
    const lib = await host.checkLibrary(dir);
    if (!lib.ok) return setNote('That folder doesn’t hold an Armory Codex library.');
    await host.switchLibrary(dir);
  };

  const deletePrevious = async (path: string) => {
    setDeleting(null);
    try {
      await host.deletePrevious(path);
    } catch (e) {
      setNote(message(e));
    }
    await refresh();
  };

  const err = cfg?.backup.lastError;
  const auto = Boolean(cfg?.backup.folder);

  return (
    <section className="settings-section" aria-labelledby="library-title">
      <h2 id="library-title">Library &amp; backup</h2>
      {info?.movedMissing && (
        <p className="cap-notice" role="status" data-testid="library-moved-missing">
          Your library was moved to a folder that isn’t available.{' '}
          <button type="button" className="btn btn-quiet" data-testid="library-locate" onClick={() => void locate()}>Locate…</button>
        </p>
      )}
      <p>
        Library folder: <span className="mono" data-testid="library-path">{info?.path ?? '…'}</span>
        {' · '}<span data-testid="library-size">{info ? formatBytes(info.bytes) : '…'}</span>
      </p>
      <div className="settings-actions">
        <button type="button" className="btn" data-testid="library-show" disabled={!info} onClick={() => info && void host.showInFolder(info.path)}>Show in folder</button>
        <button type="button" className="btn" data-testid="library-move" disabled={job !== null} onClick={() => void startMove()}>Move…</button>
      </div>
      {moveTo && (
        <div role="dialog" aria-label="Move the library" className="graph-confirm" data-testid="move-warning">
          <p>{SYNC_WARNING}</p>
          <div className="dialog-actions">
            <button type="button" className="btn" onClick={() => setMoveTo(null)}>Cancel</button>
            <button type="button" className="btn btn-danger" data-testid="move-anyway" onClick={() => void move(moveTo)}>Move anyway</button>
          </div>
        </div>
      )}

      <h3>Backups</h3>
      <p data-testid="backup-last">Last backup: {last.data ? formatDay(last.data) : 'never'}</p>
      <div className="settings-actions">
        <button type="button" className="btn btn-primary" data-testid="backup-now" disabled={job !== null} onClick={() => void backupNow()}>Back up now…</button>
        <button type="button" className="btn" data-testid="restore-backup" disabled={job !== null} onClick={() => void startRestore()}>Restore from a backup…</button>
      </div>
      {job && (() => {
        const box = (
          <div className="job-box">
            <p data-testid="backup-progress">{job.label}…{job.total ? ` ${job.done} of ${job.total} files` : ''}</p>
            <progress max={job.total || 1} value={job.done} />
            <button type="button" className="btn" data-testid="backup-cancel" onClick={job.cancel}>Cancel</button>
          </div>
        );
        return job.blocking
          ? <div className="job-overlay" role="dialog" aria-label={job.label}>{box}</div>
          : <div className="job-inline" role="status" aria-label={job.label}>{box}</div>;
      })()}
      {done && (
        <p className="cap-notice" role="status" data-testid="backup-done">
          {done.text}{' '}
          <button type="button" className="btn btn-quiet" onClick={() => void host.showInFolder(done.path)}>Show in folder</button>
        </p>
      )}
      {note && <p className="cap-notice" role="status">{note}</p>}
      {restore && (
        restore.check.ok ? (
          <div role="dialog" aria-label="Restore from a backup" className="graph-confirm">
            <p data-testid="restore-summary">
              {restore.missing !== undefined
                ? `${plural(restore.missing, 'picture')} ${restore.missing === 1 ? 'is' : 'are'} missing from this backup and will show as missing. Restore anyway?`
                : `Backup from ${formatDay(restore.check.manifest.createdAt)}: ${plural(restore.check.manifest.cards, 'card')}, ${plural(restore.check.manifest.pictures, 'picture')}. `
                  + `Your current library (${plural(restore.check.current.cards, 'card')}) will be kept in its folder; the app will switch to the restored library and restart.`}
            </p>
            <div className="dialog-actions">
              <button type="button" className="btn" onClick={() => { void repos.libraryOps.discardRestore(restore.path); setRestore(null); }}>Cancel</button>
              <button type="button" className="btn btn-primary" data-testid="restore-confirm" onClick={() => void confirmRestore()}>
                {restore.missing !== undefined ? 'Restore anyway' : 'Restore'}
              </button>
            </div>
          </div>
        ) : (
          <p className="field-error" role="alert" data-testid="restore-error">{restore.check.message}</p>
        )
      )}

      <h3>Automatic backups</h3>
      <label className="toolbar-field">
        <input type="checkbox" data-testid="auto-backup-toggle" checked={auto} disabled={!cfg} onChange={(e) => void toggleAuto(e.target.checked)} />
        Back up automatically when the app starts
      </label>
      {auto && cfg && (
        <div className="settings-actions">
          <span>Folder: <span className="mono" data-testid="auto-backup-folder">{cfg.backup.folder}</span></span>
          <button type="button" className="btn btn-quiet" data-testid="auto-backup-change" onClick={() => void changeFolder()}>Change…</button>
          <label className="toolbar-field">Every
            <select className="input" data-testid="auto-backup-every" value={cfg.backup.every}
              onChange={(e) => void schedule(e.target.value as BackupEvery, cfg.backup.keep)}>
              {EVERY.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </label>
          <label className="toolbar-field">Keep
            <select className="input" data-testid="auto-backup-keep" value={cfg.backup.keep}
              onChange={(e) => void schedule(cfg.backup.every, Number(e.target.value))}>
              {KEEP.map((k) => <option key={k} value={k}>{k}</option>)}
            </select>
          </label>
        </div>
      )}
      {err && (
        <p className="field-error" role="alert" data-testid="auto-backup-error">
          Last automatic backup failed on {formatDay(err.at)}: {lowerFirst(err.message)}
        </p>
      )}

      {previous.length > 0 && (
        <>
          <h3>Old library folders</h3>
          <ul className="previous-list">
            {previous.map((p, i) => (
              <li key={p.path} data-testid={`previous-folder-${i}`}>
                <span className="mono">{p.path}</span> · {p.exists ? formatBytes(p.bytes) : 'not found'}{' '}
                {p.exists && <button type="button" className="btn btn-quiet" onClick={() => void host.showInFolder(p.path)}>Show in folder</button>}
                {p.exists && <button type="button" className="btn btn-quiet btn-danger" data-testid={`previous-delete-${i}`} onClick={() => setDeleting(i)}>Delete…</button>}
              </li>
            ))}
          </ul>
          {deleting !== null && previous[deleting] && (
            <div role="dialog" aria-label="Delete old library folder" className="graph-confirm">
              <p>Delete the old library folder at {previous[deleting].path}? {formatBytes(previous[deleting].bytes)}. This can’t be undone.</p>
              <div className="dialog-actions">
                <button type="button" className="btn" onClick={() => setDeleting(null)}>Cancel</button>
                <button type="button" className="btn btn-danger" data-testid="previous-confirm" onClick={() => void deletePrevious(previous[deleting]!.path)}>Delete folder</button>
              </div>
            </div>
          )}
        </>
      )}

      <p data-testid="trash-size">
        {trash && trash.items > 0
          ? `Trash: ${plural(trash.items, 'item')}${trash.mediaBytes ? `, ${formatBytes(trash.mediaBytes)}` : ''}`
          : 'Trash: empty'}{' '}
        <Link to="/trash">Open the Trash</Link>
      </p>
    </section>
  );
}
