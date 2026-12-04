import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { renderApp } from './render';
import { makeTestRepos } from '../../helpers/test-db';
import { jpegBytes, pngBytes, svgBytes } from '../../helpers/images';
import { makeTempDir } from '../../helpers/tmp';
import type { PlatformServices } from '../../../src/ui/services';
import { pendingSaves } from '../../../src/ui/pending-saves';

const cleanups: (() => void)[] = [];
afterEach(() => cleanups.splice(0).forEach((c) => c()));

const file = (bytes: Uint8Array, name: string, type: string) => new File([new Uint8Array(bytes)], name, { type });

async function setup(services?: PlatformServices) {
  const t = await makeTestRepos();
  cleanups.push(t.cleanup);
  const card = await t.repos.cards.create({ typeKey: 'tank', name: 'Panther' });
  const app = await renderApp(`/card/${card.id}`, t.repos, services ? { services } : {});
  await screen.findByTestId('gallery');
  return { ...app, card, repos: t.repos };
}

const thumbs = () => screen.queryAllByTestId(/^gallery-thumb-/);

function paste(f: File) {
  const event = new Event('paste', { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'clipboardData', {
    value: { items: [{ kind: 'file', type: f.type, getAsFile: () => f }], files: [f] },
  });
  act(() => {
    document.body.dispatchEvent(event);
  });
}

describe('gallery', () => {
  it('starts empty, then adds uploaded files; the first becomes the cover', async () => {
    const { user, repos, card } = await setup();
    expect(screen.getByTestId('gallery')).toHaveTextContent('No images yet. Add, drop or paste photos and drawings.');
    await user.upload(screen.getByTestId('gallery-add'), [
      file(pngBytes(40, 30, { seed: 1 }), 'side.png', 'image/png'),
      file(jpegBytes(800, 600), 'front.jpg', 'image/jpeg'),
    ]);
    await waitFor(() => expect(thumbs()).toHaveLength(2));
    expect(thumbs()[0]).toHaveAttribute('data-cover', 'true');
    expect(thumbs()[1]).toHaveAttribute('data-cover', 'false');
    expect((await repos.cards.get(card.id))!.cover).not.toBeNull();
    expect(await screen.findByTestId('card-cover')).toHaveAttribute('src', (await repos.media.forCard(card.id))[0]!.thumb);
  });

  it('adds a pasted image, refuses the same one twice, and reports unsupported files', async () => {
    await setup();
    const img = file(pngBytes(20, 20, { seed: 4 }), 'image.png', 'image/png');
    paste(img);
    await waitFor(() => expect(thumbs()).toHaveLength(1));
    paste(img);
    expect(await screen.findByTestId('import-status')).toHaveTextContent('Already in this gallery');

    fireEvent.change(screen.getByTestId('gallery-add'), { target: { files: [file(svgBytes, 'logo.svg', 'image/svg+xml')] } });
    await waitFor(() => expect(screen.getByTestId('import-status')).toHaveTextContent('logo.svg: Not a supported image (JPEG, PNG, WebP or GIF)'));
    expect(thumbs()).toHaveLength(1);
  });

  it('ignores pastes inside text boxes', async () => {
    const { user } = await setup();
    await user.click(screen.getByRole('button', { name: 'Edit Nickname' }));
    const box = screen.getByRole('textbox', { name: 'Nickname' });
    const event = new Event('paste', { bubbles: true, cancelable: true });
    const f = file(pngBytes(20, 20), 'x.png', 'image/png');
    Object.defineProperty(event, 'clipboardData', { value: { items: [{ kind: 'file', type: f.type, getAsFile: () => f }], files: [f] } });
    act(() => {
      box.dispatchEvent(event);
    });
    await new Promise((r) => setTimeout(r, 50));
    expect(thumbs()).toHaveLength(0);
  });

  it('imports files dropped on the window (paths from the desktop shell)', async () => {
    let drop: ((paths: string[]) => void) | undefined;
    const services: PlatformServices = {
      onFileDrop: (cb) => {
        drop = cb;
        return () => {
          drop = undefined;
        };
      },
      saveFile: () => Promise.resolve(null),
    };
    await setup(services);
    const tmp = makeTempDir();
    cleanups.push(tmp.cleanup);
    const path = join(tmp.dir, 'dropped.jpg');
    writeFileSync(path, jpegBytes(640, 480));
    act(() => drop!([path]));
    await waitFor(() => expect(thumbs()).toHaveLength(1));
  });

  it('reorders by dragging a thumbnail past its neighbour, and keeps the order', async () => {
    const { user, repos, card } = await setup();
    await user.upload(screen.getByTestId('gallery-add'), [1, 2, 3].map((n) => file(pngBytes(10, 10, { seed: n }), `${n}.png`, 'image/png')));
    await waitFor(() => expect(thumbs()).toHaveLength(3));
    const before = (await repos.media.forCard(card.id)).map((i) => i.id);
    // jsdom has no layout: give each thumbnail a 120 px slot.
    for (const el of thumbs()) {
      const i = Number(el.getAttribute('data-index'));
      el.getBoundingClientRect = () => ({ left: i * 130, right: i * 130 + 120, width: 120, top: 0, bottom: 120, height: 120, x: i * 130, y: 0, toJSON: () => ({}) });
    }
    const first = thumbs()[0]!;
    fireEvent.pointerDown(first, { clientX: 60, clientY: 60, button: 0, pointerId: 1 });
    fireEvent.pointerMove(first, { clientX: 150, clientY: 60, pointerId: 1 });
    fireEvent.pointerMove(first, { clientX: 330, clientY: 60, pointerId: 1 });
    fireEvent.pointerUp(first, { clientX: 330, clientY: 60, pointerId: 1 });
    await waitFor(async () => expect((await repos.media.forCard(card.id)).map((i) => i.id)).toEqual([before[1], before[2], before[0]]));
    await waitFor(() => expect(thumbs().map((t) => t.getAttribute('data-testid'))).toEqual([before[1], before[2], before[0]].map((id) => `gallery-thumb-${id}`)));
  });

  it('edits details in the viewer, sets the cover, and removes with undo', async () => {
    const { user, repos, card } = await setup();
    const s = await repos.sources.create({ kind: 'website', title: 'Bundesarchiv' });
    await user.upload(screen.getByTestId('gallery-add'), [1, 2].map((n) => file(pngBytes(10, 10, { seed: n }), `${n}.png`, 'image/png')));
    await waitFor(() => expect(thumbs()).toHaveLength(2));
    const [a, b] = await repos.media.forCard(card.id);

    await user.click(within(thumbs()[1]!).getByRole('button'));
    const viewer = await screen.findByTestId('viewer');
    await user.type(within(viewer).getByTestId('viewer-caption'), 'Turret rear');
    await user.type(within(viewer).getByTestId('viewer-credit'), 'Bundesarchiv Bild 101I');
    await user.type(within(viewer).getByTestId('viewer-date'), 'c. 1944');
    await user.type(within(viewer).getByTestId('viewer-license'), 'CC BY-SA 3.0 DE');
    await user.type(within(viewer).getByTestId('viewer-license-url'), 'https://creativecommons.org/licenses/by-sa/3.0/de/');
    await user.click(within(viewer).getByTestId('viewer-caption')); // blur the last field
    await user.click(await within(within(viewer).getByTestId('viewer-source')).findByTestId(`source-option-${s.id}`));
    await waitFor(async () => expect((await repos.media.forCard(card.id))[1]).toMatchObject({
      caption: 'Turret rear', credit: 'Bundesarchiv Bild 101I', date: { y: 1944, approx: true }, license: 'CC BY-SA 3.0 DE',
      licenseUrl: 'https://creativecommons.org/licenses/by-sa/3.0/de/', sourceId: s.id,
    }));

    await user.click(within(viewer).getByTestId('viewer-cover'));
    await waitFor(() => expect(screen.getByTestId('card-cover')).toHaveAttribute('src', b!.thumb));
    await waitFor(() => expect(thumbs()[1]).toHaveAttribute('data-cover', 'true'));

    await repos.sources.remove(s.id);
    await user.click(within(viewer).getByTestId('viewer-prev'));
    await user.click(within(viewer).getByTestId('viewer-next'));
    // The viewer reads the source fresh: a deleted one says so.
    await waitFor(() => expect(within(screen.getByTestId('viewer')).getByTestId('viewer-source')).toBeInTheDocument());

    await user.click(within(screen.getByTestId('viewer')).getByTestId('viewer-remove'));
    await waitFor(() => expect(thumbs()).toHaveLength(1));
    expect(screen.getByTestId('card-cover')).toHaveAttribute('src', a!.thumb);
    await user.click(within(screen.getByTestId('undo-toast')).getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(thumbs()).toHaveLength(2));
    await waitFor(() => expect(screen.getByTestId('card-cover')).toHaveAttribute('src', b!.thumb));
  });

  it('keeps typed details when the viewer closes by its backdrop or the app closes, without leaving the field', async () => {
    const { user, repos, card } = await setup();
    await user.upload(screen.getByTestId('gallery-add'), [file(pngBytes(10, 10, { seed: 3 }), '3.png', 'image/png')]);
    await waitFor(() => expect(thumbs()).toHaveLength(1));
    await user.click(within(thumbs()[0]!).getByRole('button'));
    await user.type(await screen.findByTestId('viewer-credit'), 'US Army');
    await act(() => pendingSaves.flush());
    expect((await repos.media.forCard(card.id))[0]!.credit).toBe('US Army');

    await user.type(screen.getByTestId('viewer-caption'), 'Hull side');
    fireEvent.mouseDown(document.querySelector('.viewer-overlay')!);
    await waitFor(() => expect(screen.queryByTestId('viewer')).toBeNull());
    await waitFor(async () => expect((await repos.media.forCard(card.id))[0]!.caption).toBe('Hull side'));
  });

  it('opens web addresses in the system browser and originals in the system viewer', async () => {
    const opened: string[] = [];
    const services: PlatformServices = {
      saveFile: () => Promise.resolve(null),
      openExternal: (url) => {
        opened.push(`web ${url}`);
        return Promise.resolve();
      },
      openMedia: (url) => {
        opened.push(`media ${url}`);
        return Promise.resolve();
      },
    };
    const t = await makeTestRepos();
    cleanups.push(t.cleanup);
    const { repos } = t;
    const s = await repos.sources.create({ kind: 'website', title: 'Tank Encyclopedia', url: 'https://tanks-encyclopedia.com' });
    const card = await repos.cards.create({ typeKey: 'tank', name: 'Panther' });
    const { user } = await renderApp(`/card/${card.id}`, repos, { services });
    await screen.findByTestId('gallery');
    await user.upload(screen.getByTestId('gallery-add'), [file(pngBytes(10, 10, { seed: 31 }), '31.png', 'image/png')]);
    await waitFor(() => expect(thumbs()).toHaveLength(1));
    const [img] = await repos.media.forCard(card.id);
    await user.click(within(thumbs()[0]!).getByRole('button'));
    await user.click(await screen.findByRole('link', { name: 'Open original' }));
    expect(opened).toEqual([`media ${img!.original}`]);

    await user.click(within(screen.getByTestId('viewer')).getByRole('button', { name: 'Close' }));
    await user.click(screen.getByTestId('nav-sources'));
    await user.click(await screen.findByRole('link', { name: 'Tank Encyclopedia' }));
    await user.click(await screen.findByRole('link', { name: 'Open web address' }));
    expect(opened).toEqual([`media ${img!.original}`, `web ${s.url}`]);
  });

  it('shows "(deleted source)" for an image whose source was deleted, and covers on library tiles', async () => {
    const t = await makeTestRepos();
    cleanups.push(t.cleanup);
    const { repos } = t;
    const card = await repos.cards.create({ typeKey: 'tank', name: 'Panther' });
    const s = await repos.sources.create({ kind: 'book', title: 'Old book' });
    const img = await repos.media.add(card.id, { bytes: pngBytes(10, 10) });
    await repos.media.update(img.id, { sourceId: s.id });
    await repos.sources.remove(s.id);

    const { user } = await renderApp('/', repos);
    expect(await screen.findByTestId(`tile-cover-${card.id}`)).toHaveAttribute('src', img.thumb);
    await user.click(screen.getByTestId(`grid-card-${card.id}`));
    await user.click(within(await screen.findByTestId(`gallery-thumb-${img.id}`)).getByRole('button'));
    expect(await within(await screen.findByTestId('viewer-source')).findByText(/\(deleted source\)/)).toBeInTheDocument();
  });
});
