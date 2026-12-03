import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { renderApp } from './render';
import { makeTestRepos } from '../../helpers/test-db';
import { pngBytes } from '../../helpers/images';
import type { PlatformServices } from '../../../src/ui/services';
import { pendingSaves } from '../../../src/ui/pending-saves';
import * as exportPng from '../../../src/ui/gallery/exportPng';

const { exportScale, renderAnnotatedPng } = exportPng;

// jsdom cannot decode images or draw on a canvas; the real drawing is checked end to end.
vi.mock('../../../src/ui/gallery/exportPng', async (original) => ({
  ...(await original<typeof exportPng>()),
  renderAnnotatedPng: vi.fn(() => Promise.resolve(new Uint8Array([137, 80, 78, 71]))),
}));

const cleanups: (() => void)[] = [];
afterEach(() => cleanups.splice(0).forEach((c) => c()));

async function setup(services?: PlatformServices) {
  const t = await makeTestRepos();
  cleanups.push(t.cleanup);
  const { repos } = t;
  const card = await repos.cards.create({
    typeKey: 'tank', name: 'Panther',
    data: { armor: { v: [{ _id: 'r1', zone: { v: 'hull_upper_front' }, thickness: { v: 0.1 }, angle: { v: 10 } }] } },
  });
  const img = await repos.media.add(card.id, { bytes: pngBytes(400, 300) });
  const app = await renderApp(`/card/${card.id}`, repos, services ? { services } : {});
  await openEditor(app.user, img.id);
  return { ...app, card, img, repos };
}

type User = Awaited<ReturnType<typeof renderApp>>['user'];

async function openEditor(user: User, imageId: string) {
  await user.click(within(await screen.findByTestId(`gallery-thumb-${imageId}`)).getByRole('button'));
  await user.click(await screen.findByTestId('viewer-annotate'));
  await screen.findByTestId('annot-editor');
}

async function closeEditorAndViewer(user: User) {
  await user.click(screen.getByTestId('annot-done'));
  await user.click(within(await screen.findByTestId('viewer')).getByRole('button', { name: 'Close' }));
  await waitFor(() => expect(screen.queryByTestId('viewer')).toBeNull());
}

const canvas = () => screen.getByTestId('annot-canvas');
const shapes = () => screen.queryAllByTestId(/^annot-shape-/);
type P = { x: number; y: number };
function drag(from: P, to: P) {
  fireEvent.pointerDown(canvas(), { clientX: from.x, clientY: from.y, button: 0, pointerId: 1 });
  fireEvent.pointerMove(canvas(), { clientX: (from.x + to.x) / 2, clientY: (from.y + to.y) / 2, pointerId: 1 });
  fireEvent.pointerMove(canvas(), { clientX: to.x, clientY: to.y, pointerId: 1 });
  fireEvent.pointerUp(canvas(), { clientX: to.x, clientY: to.y, pointerId: 1 });
}
const click = (at: P) => drag(at, at);

describe('annotation editor', () => {
  it('draws a zone whose linked label follows the card, and shows a broken link as a dash', async () => {
    const { user } = await setup();
    await user.click(screen.getByTestId('annot-tool-zone'));
    drag({ x: 50, y: 40 }, { x: 200, y: 120 });
    expect(shapes()).toHaveLength(1);
    expect(shapes()[0]).toHaveAttribute('data-type', 'zone');

    await user.selectOptions(screen.getByTestId('annot-text-mode'), 'linked');
    const link = screen.getByTestId('annot-link');
    await user.selectOptions(link, within(link).getByRole('option', { name: 'Armor zones › Hull upper front › Thickness' }));
    await user.type(screen.getByTestId('annot-prefix'), 'UFP ');
    expect(within(shapes()[0]!).getByText('UFP 100 mm')).toBeInTheDocument();

    await closeEditorAndViewer(user);
    const cell = await screen.findByTestId('cell-armor-0-thickness');
    await user.click(within(cell).getByRole('button', { name: /^(edit|change)\b/i }));
    const input = within(cell).getByRole('textbox');
    await user.clear(input);
    await user.type(input, '120{Enter}');
    await waitFor(() => expect(screen.getByTestId('cell-armor-0-thickness')).toHaveTextContent('120'));

    const imageId = screen.getAllByTestId(/^gallery-thumb-/)[0]!.getAttribute('data-testid')!.replace('gallery-thumb-', '');
    await openEditor(user, imageId);
    expect(await within(shapes()[0]!).findByText('UFP 120 mm')).toBeInTheDocument();

    await closeEditorAndViewer(user);
    await user.click(screen.getByTestId('remove-row-armor-0'));
    await waitFor(() => expect(screen.queryByTestId('cell-armor-0-thickness')).toBeNull());
    await openEditor(user, imageId);
    const dash = await within(shapes()[0]!).findByText('—');
    expect(dash).toHaveClass('broken');
  });

  it('adds arrows, auto-numbered markers and free labels, with undo, redo and Del', async () => {
    const { user } = await setup();
    await user.click(screen.getByTestId('annot-tool-arrow'));
    drag({ x: 10, y: 10 }, { x: 100, y: 100 });
    await user.click(screen.getByTestId('annot-tool-number'));
    click({ x: 30, y: 200 });
    click({ x: 60, y: 200 });
    expect(shapes().map((s) => s.getAttribute('data-type'))).toEqual(['arrow', 'number', 'number']);
    expect(within(shapes()[1]!).getByText('1')).toBeInTheDocument();
    expect(within(shapes()[2]!).getByText('2')).toBeInTheDocument();

    await user.click(screen.getByTestId('annot-undo'));
    expect(shapes()).toHaveLength(2);
    await user.click(screen.getByTestId('annot-redo'));
    expect(shapes()).toHaveLength(3);
    await user.keyboard('{Control>}z{/Control}');
    expect(shapes()).toHaveLength(2);
    await user.keyboard('{Control>}y{/Control}');
    expect(shapes()).toHaveLength(3);

    await user.click(screen.getByTestId('annot-tool-label'));
    click({ x: 150, y: 150 });
    expect(shapes()[3]).toHaveAttribute('data-type', 'label');
    const text = screen.getByTestId('annot-text');
    await user.clear(text);
    await user.type(text, 'Driver');
    expect(within(shapes()[3]!).getByText('Driver')).toBeInTheDocument();

    await user.click(screen.getByTestId('annot-tool-select'));
    await user.keyboard('{Delete}');
    expect(shapes()).toHaveLength(3);
    expect(screen.queryByText('Driver')).toBeNull();

    // Select the arrow by clicking it, then delete it from the panel.
    await user.click(screen.getByTestId('annot-tool-select'));
    fireEvent.pointerDown(shapes()[0]!.querySelector('.annot-hit')!, { clientX: 50, clientY: 50, button: 0, pointerId: 1 });
    fireEvent.pointerUp(canvas(), { clientX: 50, clientY: 50, pointerId: 1 });
    await user.click(screen.getByTestId('annot-delete'));
    expect(shapes().map((s) => s.getAttribute('data-type'))).toEqual(['number', 'number']);
  });

  it('saves right away when pending saves are flushed, and marks the thumbnail annotated', async () => {
    const { user, repos, img } = await setup();
    await user.click(screen.getByTestId('annot-tool-zone'));
    drag({ x: 20, y: 20 }, { x: 80, y: 80 });
    await act(() => pendingSaves.flush());
    expect(await repos.media.annotation(img.id)).toHaveLength(1);

    await closeEditorAndViewer(user);
    const thumb = screen.getByTestId(`gallery-thumb-${img.id}`);
    await waitFor(() => expect(thumb).toHaveAttribute('data-annotated', 'true'));
    expect(await within(thumb).findByTestId('thumb-annotation')).toBeInTheDocument();
  });

  it('exports a PNG through the save service with a name from the card and caption', async () => {
    const saveFile = vi.fn((_bytes: Uint8Array, _name: string) => Promise.resolve<string | null>('C:/out.png'));
    const { user, img } = await setup({ saveFile });
    await user.click(screen.getByTestId('annot-tool-number'));
    click({ x: 40, y: 40 });
    await user.click(screen.getByTestId('annot-export'));
    await waitFor(() => expect(saveFile).toHaveBeenCalledTimes(1));
    expect(saveFile.mock.calls[0]![1]).toBe('Panther - 1.png');
    const [src, svg, w, h] = vi.mocked(renderAnnotatedPng).mock.calls[0]!;
    expect(src).toBe(img.original);
    expect(svg).toContain('<circle');
    expect([w, h]).toEqual([400, 300]);
    expect(screen.queryByTestId('annot-scaled-note')).toBeNull();
  });

  it('scales exports down to the canvas limits', () => {
    expect(exportScale(4000, 3000)).toBe(1);
    expect(exportScale(16384, 16384)).toBe(1);
    expect(exportScale(32768, 1000)).toBe(0.5);
    expect(exportScale(20000, 20000)).toBeCloseTo(Math.sqrt(268_435_456 / 400_000_000));
  });
});
