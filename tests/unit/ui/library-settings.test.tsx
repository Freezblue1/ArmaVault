/* eslint-disable @typescript-eslint/require-await -- stubbed database copies answer at once */
import { describe, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { renderApp } from './render';
import { makeTestRepos, manualClock } from '../../helpers/test-db';
import { FakeLibraryHost } from '../../helpers/fake-library-host';
import { pngBytes } from '../../helpers/images';
import { MIGRATIONS } from '../../../src/core/db/migrations';
import { pendingSaves } from '../../../src/ui/pending-saves';

const MAX = Math.max(...MIGRATIONS.map((m) => m.version));

async function setup() {
  const host = new FakeLibraryHost();
  const made = await makeTestRepos({ host, clock: manualClock('2026-12-15T10:00:00.000Z') });
  made.db.backup = async () => undefined;
  return { host, ...made };
}

describe('Settings → Library & backup', () => {
  it('shows the library and backs up now', async () => {
    const { host, repos } = await setup();
    const card = await repos.cards.create({ typeKey: 'tank', name: 'A' });
    await repos.cards.create({ typeKey: 'tank', name: 'B' });
    await repos.cards.create({ typeKey: 'tank', name: 'C' });
    await repos.media.add(card.id, { bytes: pngBytes(20, 20, { seed: 1 }) });
    await repos.media.add(card.id, { bytes: pngBytes(20, 20, { seed: 2 }) });
    const { user } = await renderApp('/settings', repos);
    expect(await screen.findByTestId('library-path')).toHaveTextContent('C:/lib/library');
    expect(screen.getByTestId('backup-last')).toHaveTextContent('Last backup: never');

    let release!: () => void;
    host.during = () => new Promise<void>((r) => (release = r));
    await user.click(screen.getByTestId('backup-now'));
    expect(await screen.findByTestId('backup-progress')).toHaveTextContent('Backing up…');
    expect(screen.getByTestId('backup-now')).toBeDisabled();
    release();
    const done = await screen.findByTestId('backup-done');
    expect(done).toHaveTextContent('Backed up 3 cards and 2 pictures');
    expect(done).toHaveTextContent('to C:/out/Armory Codex backup 2026-12-15.zip');
    await user.click(within(done).getByRole('button', { name: 'Show in folder' }));
    expect(host.called('showInFolder')[0]!.args).toEqual(['C:/out/Armory Codex backup 2026-12-15.zip']);
    expect(screen.getByTestId('backup-last')).toHaveTextContent('Last backup: 15 Dec 2026');
  });

  it('cancels a running backup', async () => {
    const { host, repos } = await setup();
    let stop!: (e: Error) => void;
    host.during = () => new Promise<void>((_, reject) => (stop = reject));
    const { user } = await renderApp('/settings', repos);
    await user.click(await screen.findByTestId('backup-now'));
    await user.click(await screen.findByTestId('backup-cancel'));
    expect(host.cancelled).toBe(true);
    stop(new Error('Cancelled'));
    expect(await screen.findByText('Backup cancelled.')).toBeInTheDocument();
  });

  it('saves an edit still being typed before backing up', async () => {
    const { host, repos } = await setup();
    // An editor with a debounced save: flushing starts the save, which lands a moment later.
    const off = pendingSaves.onFlush(() => {
      void pendingSaves.track(new Promise<void>((r) => setTimeout(() => {
        host.calls.push({ fn: 'editSaved', args: [] });
        r();
      }, 20)));
    });
    try {
      const { user } = await renderApp('/settings', repos);
      await user.click(await screen.findByTestId('backup-now'));
      expect(await screen.findByTestId('backup-done')).toBeInTheDocument();
      const order = host.calls.map((c) => c.fn);
      expect(order).toContain('editSaved');
      expect(order.indexOf('editSaved')).toBeLessThan(order.indexOf('writeBackup'));
    } finally {
      off();
    }
  });

  it('keeps the rest of the app usable while backing up', async () => {
    const { host, repos } = await setup();
    let release!: () => void;
    host.during = () => new Promise<void>((r) => (release = r));
    const { user } = await renderApp('/settings', repos);
    await user.click(await screen.findByTestId('backup-now'));
    expect(await screen.findByTestId('backup-progress')).toHaveTextContent('Backing up…');
    expect(screen.queryByRole('dialog', { name: 'Backing up' })).toBeNull();
    expect(document.querySelector('.job-overlay')).toBeNull();
    release();
    expect(await screen.findByTestId('backup-done')).toBeInTheDocument();
  });

  it('turns automatic backups on only once a folder is picked, and saves the schedule', async () => {
    const { host, repos } = await setup();
    const { user } = await renderApp('/settings', repos);
    const toggle = await screen.findByTestId('auto-backup-toggle');
    host.picks.folder = null;
    await user.click(toggle);
    await waitFor(() => expect(host.called('pickFolder')).toHaveLength(1));
    expect(toggle).not.toBeChecked();
    host.picks.folder = 'D:\\Backups';
    await user.click(toggle);
    await waitFor(() => expect(toggle).toBeChecked());
    expect(screen.getByTestId('auto-backup-folder')).toHaveTextContent('D:\\Backups');
    await user.selectOptions(screen.getByTestId('auto-backup-every'), 'month');
    await user.selectOptions(screen.getByTestId('auto-backup-keep'), '8');
    await waitFor(() => expect(host.cfg.backup).toMatchObject({ folder: 'D:\\Backups', every: 'month', keep: 8 }));
  });

  it('shows a failed automatic backup', async () => {
    const { host, repos } = await setup();
    host.cfg.backup = { folder: 'D:\\Backups', every: 'week', keep: 4, lastError: { at: '2026-12-15T08:00:00.000Z', message: 'The folder D:\\Backups isn’t available.' } };
    await renderApp('/settings', repos);
    expect(await screen.findByTestId('auto-backup-error'))
      .toHaveTextContent('Last automatic backup failed on 15 Dec 2026: the folder D:\\Backups isn’t available.');
  });

  it('tells about a failed automatic backup once at start', async () => {
    const { host, repos } = await setup();
    host.cfg.backup = { folder: 'D:\\B', every: 'week', keep: 4, lastError: { at: '2026-12-15T08:00:00.000Z', message: 'The folder D:\\B isn’t available.' } };
    localStorage.clear();
    const first = await renderApp('/', repos);
    expect(await first.findByTestId('undo-toast')).toHaveTextContent('Automatic backup failed: The folder D:\\B isn’t available.');
    first.unmount();
    await renderApp('/', repos);
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByTestId('undo-toast')).toBeNull();
  });

  it('restores a backup after showing what it holds', async () => {
    const { host, repos } = await setup();
    for (const n of ['A', 'B', 'C', 'D']) await repos.cards.create({ typeKey: 'tank', name: n });
    host.picks.open = 'E:/Armory Codex backup 2026-12-15.zip';
    host.backups.set(host.picks.open, { format: 1, app: '0.6.0', schema: MAX, createdAt: '2026-12-15T09:00:00.000Z', cards: 3, pictures: 2, sources: 0, mediaBytes: 1 });
    host.checkResult = { ok: true, schema: MAX };
    const { user } = await renderApp('/settings', repos);
    await user.click(await screen.findByTestId('restore-backup'));
    expect(await screen.findByTestId('restore-summary')).toHaveTextContent(
      'Backup from 15 Dec 2026: 3 cards, 2 pictures. Your current library (4 cards) will be kept in its folder; the app will switch to the restored library and restart.',
    );
    await user.click(screen.getByTestId('restore-confirm'));
    await waitFor(() => expect(host.called('switchLibrary')).toHaveLength(1));
  });

  it('removes the unpacked backup when the owner cancels at missing pictures', async () => {
    const { host, repos } = await setup();
    host.picks.open = 'C:/b.zip';
    host.backups.set('C:/b.zip', { format: 1, app: '0.6.0', schema: MAX, createdAt: '2026-12-14T09:00:00.000Z', cards: 2, pictures: 4, sources: 0, mediaBytes: 9 });
    host.extractResult = { dir: 'C:/lib/library-restored-2026-12-15', missing: 3 };
    host.checkResult = { ok: true, schema: MAX };
    const { user } = await renderApp('/settings', repos);
    await user.click(await screen.findByTestId('restore-backup'));
    await user.click(await screen.findByTestId('restore-confirm'));
    expect(await screen.findByTestId('restore-summary')).toHaveTextContent('3 pictures are missing');
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(host.called('discardRestore').map((c) => c.args[0])).toEqual(['C:/lib/library-restored-2026-12-15']));
    expect(host.called('switchLibrary')).toHaveLength(0);
  });

  it('refuses a backup from a newer version', async () => {
    const { host, repos } = await setup();
    host.picks.open = 'E:/new.zip';
    host.backups.set('E:/new.zip', { format: 1, app: '9.0.0', schema: MAX + 1, createdAt: '2026-12-15T09:00:00.000Z', cards: 1, pictures: 0, sources: 0, mediaBytes: 0 });
    const { user } = await renderApp('/settings', repos);
    await user.click(await screen.findByTestId('restore-backup'));
    expect(await screen.findByTestId('restore-error')).toHaveTextContent('made by a newer version of Armory Codex');
    expect(screen.queryByTestId('restore-confirm')).toBeNull();
  });

  it('warns before moving into a synced folder, and not otherwise', async () => {
    const { host, repos } = await setup();
    host.picks.folder = 'C:\\Users\\Miche\\OneDrive\\Документы\\Armory Codex';
    const { user } = await renderApp('/settings', repos);
    await user.click(await screen.findByTestId('library-move'));
    expect(await screen.findByTestId('move-warning')).toHaveTextContent(
      'Cloud sync can corrupt a library while the app is writing to it. Keep the library on this PC and send automatic backups to this folder instead.',
    );
    expect(host.called('copyLibrary')).toHaveLength(0);
    await user.click(screen.getByTestId('move-anyway'));
    await waitFor(() => expect(host.called('switchLibrary')[0]!.args).toEqual([host.picks.folder]));

    host.picks.folder = 'D:\\Armory';
    await user.click(screen.getByTestId('library-move'));
    await waitFor(() => expect(host.called('switchLibrary')).toHaveLength(2));
    expect(screen.queryByTestId('move-warning')).toBeNull();
  });

  it('lists old library folders and deletes one after asking', async () => {
    const { host, repos } = await setup();
    host.previousResult = [{ path: 'C:\\old library', bytes: 6.1 * 1024 ** 3, exists: true }];
    const { user } = await renderApp('/settings', repos);
    expect(await screen.findByTestId('previous-folder-0')).toHaveTextContent('C:\\old library');
    await user.click(screen.getByTestId('previous-delete-0'));
    expect(await screen.findByRole('dialog')).toHaveTextContent('Delete the old library folder at C:\\old library? 6.1 GB. This can’t be undone.');
    await user.click(screen.getByTestId('previous-confirm'));
    await waitFor(() => expect(host.called('deletePrevious')[0]!.args).toEqual(['C:\\old library']));
    await waitFor(() => expect(screen.queryByTestId('previous-folder-0')).toBeNull());
  });

  it('offers Locate… when the moved library isn’t found', async () => {
    const { host, repos } = await setup();
    host.infoResult = { ...host.infoResult, movedMissing: true };
    host.picks.folder = 'E:\\not a library';
    host.checkResult = { ok: false, schema: 0, error: 'No armory.db in that folder' };
    const { user } = await renderApp('/settings', repos);
    expect(await screen.findByTestId('library-moved-missing')).toHaveTextContent('Your library was moved to a folder that isn’t available.');
    await user.click(screen.getByTestId('library-locate'));
    expect(await screen.findByText('That folder doesn’t hold an Armory Codex library.')).toBeInTheDocument();
    host.picks.folder = 'E:\\Armory';
    host.checkResult = { ok: true, schema: MAX };
    await user.click(screen.getByTestId('library-locate'));
    await waitFor(() => expect(host.called('switchLibrary')[0]!.args).toEqual(['E:\\Armory']));
  });

  it('shows how much the Trash holds', async () => {
    const { repos } = await setup();
    const c = await repos.cards.create({ typeKey: 'tank', name: 'A' });
    await repos.cards.softDelete(c.id);
    await renderApp('/settings', repos);
    expect(await screen.findByTestId('trash-size')).toHaveTextContent('Trash: 1 item');
  });
});
