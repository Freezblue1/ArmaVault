import { describe, expect, it } from 'vitest';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { renderApp } from './render';
import { makeTestRepos } from '../../helpers/test-db';
import { pngBytes } from '../../helpers/images';
import { pendingSaves } from '../../../src/ui/pending-saves';

describe('Phase 5 leftovers in the UI', () => {
  it('(3) Hide empty hides a cleared field that still carries a citation', async () => {
    const { repos } = await makeTestRepos();
    const s = await repos.sources.create({ kind: 'book', title: 'Jentz' });
    const card = await repos.cards.create({ typeKey: 'tank', name: 'Tiger I', data: { nickname: { v: 'Tiger' } } });
    await repos.cards.setCitations(card.id, { field: 'number_built' }, [{ sourceId: s.id }]);
    const { user } = await renderApp(`/card/${card.id}`, repos);
    await screen.findByTestId('field-number_built');
    await user.click(screen.getByTestId('toggle-hide-empty'));
    expect(screen.queryByTestId('field-number_built')).not.toBeInTheDocument();
    expect(screen.getByTestId('field-nickname')).toBeInTheDocument();
  });

  it('(4) Delete sample data names the owner’s pictures on sample cards', async () => {
    const { repos, db } = await makeTestRepos();
    await repos.maintenance.loadSamples();
    const [sample] = await db.query<{ id: string }>('SELECT id FROM card WHERE is_sample = 1 LIMIT 1');
    for (const seed of [1, 2, 3]) await repos.media.add(sample!.id, { bytes: pngBytes(10, 10, { seed }) });
    const { user } = await renderApp('/settings', repos);
    await user.click(await screen.findByTestId('delete-samples'));
    const dialog = await screen.findByRole('alertdialog');
    await waitFor(() => expect(dialog.querySelector('p')!.textContent).toMatch(/…and 3 pictures you added to sample cards\.$/));
  });

  it('(9) refuses a picked or pasted file over 100 MB without reading it', async () => {
    const { repos } = await makeTestRepos();
    const card = await repos.cards.create({ typeKey: 'tank', name: 'Panther' });
    const { user } = await renderApp(`/card/${card.id}`, repos);
    const big = new File([new Uint8Array(pngBytes(10, 10))], 'huge.png', { type: 'image/png' });
    Object.defineProperty(big, 'size', { value: 150 * 1024 * 1024 });
    let read = false;
    big.arrayBuffer = () => {
      read = true;
      return Promise.resolve(new ArrayBuffer(0));
    };
    await user.upload(await screen.findByTestId('gallery-add'), big);
    expect(await screen.findByText('huge.png: Larger than 100 MB')).toBeInTheDocument();
    expect(read).toBe(false);
  });

  it('(5) a failed drawing save shows Try again and keeps the drawing', async () => {
    const { repos } = await makeTestRepos();
    const card = await repos.cards.create({ typeKey: 'tank', name: 'Panther' });
    const img = await repos.media.add(card.id, { bytes: pngBytes(400, 300) });
    const save = repos.media.saveAnnotation.bind(repos.media);
    let fail = true;
    repos.media.saveAnnotation = (id, shapes) => (fail ? Promise.reject(new Error('disk full')) : save(id, shapes));
    const { user } = await renderApp(`/card/${card.id}`, repos);
    await user.click(within(await screen.findByTestId(`gallery-thumb-${img.id}`)).getByRole('button'));
    await user.click(await screen.findByTestId('viewer-annotate'));
    await screen.findByTestId('annot-editor');
    await user.click(screen.getByTestId('annot-tool-zone'));
    const canvas = screen.getByTestId('annot-canvas');
    fireEvent.pointerDown(canvas, { clientX: 20, clientY: 20, button: 0, pointerId: 1 });
    fireEvent.pointerMove(canvas, { clientX: 80, clientY: 80, pointerId: 1 });
    fireEvent.pointerUp(canvas, { clientX: 80, clientY: 80, pointerId: 1 });
    await act(() => pendingSaves.flush());

    const error = await screen.findByTestId('annot-save-error');
    expect(error).toHaveTextContent('Couldn’t save the drawing.');
    expect(screen.queryAllByTestId(/^annot-shape-/)).toHaveLength(1);
    fail = false;
    await user.click(within(error).getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(screen.queryByTestId('annot-save-error')).toBeNull());
    expect(await repos.media.annotation(img.id)).toHaveLength(1);
  });
});
