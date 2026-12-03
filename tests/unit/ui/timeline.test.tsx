import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { renderApp } from './render';
import { makeTestRepos } from '../../helpers/test-db';
import { TimelineView } from '../../../src/ui/timeline/TimelineView';
import type { TimelineData } from '../../../src/core/repo';

async function withSamples() {
  const { repos } = await makeTestRepos();
  await repos.maintenance.loadSamples();
  const id = async (name: string) => (await repos.cards.list({ nameQuery: name }))[0]!.id;
  return { repos, panther: await id('Panther Ausf. A'), t34: await id('T-34 (1941)'), ww2: await id('World War II'), korea: await id('Korean War'), kursk: await id('Battle of Kursk') };
}

const widthOf = (el: HTMLElement) => parseFloat(el.style.width);

describe('timeline page', () => {
  it('groups the sample vehicles by nation with war bands', async () => {
    const { repos, panther, ww2, korea, kursk } = await withSamples();
    await renderApp('/timeline', repos);
    expect(await screen.findByTestId('timeline-group-de_1933')).toHaveTextContent('Germany (1933–45)');
    expect(screen.getByTestId('timeline-group-su')).toHaveTextContent('Soviet Union');
    expect(screen.getByTestId(`timeline-bar-${panther}-de_1933`)).toHaveTextContent('Panther Ausf. A');
    expect(screen.getByTestId(`timeline-band-${ww2}`)).toHaveClass('war');
    expect(screen.getByTestId(`timeline-band-${ww2}`)).toHaveTextContent('World War II');
    expect(screen.getByTestId(`timeline-band-${korea}`)).toHaveClass('war');
    expect(screen.getByTestId(`timeline-band-${kursk}`)).toHaveClass('other');
  });

  it('zooms in and out, widening and narrowing bars', async () => {
    const { repos, panther } = await withSamples();
    const { user } = await renderApp('/timeline', repos);
    const bar = () => screen.getByTestId(`timeline-bar-${panther}-de_1933`);
    await screen.findByTestId(`timeline-bar-${panther}-de_1933`);
    const before = widthOf(bar());
    await user.click(screen.getByTestId('timeline-zoom-in'));
    expect(widthOf(bar())).toBeGreaterThan(before);
    await user.click(screen.getByTestId('timeline-zoom-out'));
    await user.click(screen.getByTestId('timeline-zoom-out'));
    expect(widthOf(bar())).toBeLessThan(before);
    await user.click(screen.getByTestId('timeline-fit'));
    expect(widthOf(bar())).toBeCloseTo(before, 5);
  });

  it('regroups by role', async () => {
    const { repos, panther } = await withSamples();
    const { user } = await renderApp('/timeline', repos);
    await screen.findByTestId(`timeline-bar-${panther}-de_1933`);
    await user.selectOptions(screen.getByTestId('timeline-group'), 'role');
    expect(await screen.findByTestId(`timeline-bar-${panther}-medium`)).toBeInTheDocument();
    expect(screen.getByTestId('timeline-group-medium')).toHaveTextContent('Medium');
    expect(screen.queryByTestId(`timeline-bar-${panther}-de_1933`)).not.toBeInTheDocument();
  });

  it('filters with the library filter bar', async () => {
    const { repos, panther, t34 } = await withSamples();
    const q = { conditions: [{ kind: 'text', query: 'Panther' }], sort: { path: '$name', dir: 'asc' } };
    await renderApp(`/timeline?q=${encodeURIComponent(JSON.stringify(q))}`, repos);
    expect(await screen.findByTestId(`timeline-bar-${panther}-de_1933`)).toBeInTheDocument();
    expect(screen.queryByTestId(`timeline-bar-${t34}-su`)).not.toBeInTheDocument();
    expect(screen.getByText(/add filter/i)).toBeInTheDocument();
  });

  it('opens a card from its bar', async () => {
    const { repos, panther } = await withSamples();
    const { user } = await renderApp('/timeline', repos);
    await user.click(await screen.findByTestId(`timeline-bar-${panther}-de_1933`));
    expect(await screen.findByTestId('card-name')).toHaveTextContent('Panther Ausf. A');
  });

  it('marks open ends, approximate dates and prototypes, and counts cards without dates', async () => {
    const { repos } = await makeTestRepos();
    const abrams = await repos.cards.create({ typeKey: 'tank', name: 'Abrams', data: { service_entry: { v: { y: 1980, approx: true } } } });
    const maus = await repos.cards.create({ typeKey: 'tank', name: 'Maus', data: { first_prototype: { v: { y: 1944 } }, service_status: { v: 'prototype_only' } } });
    await repos.cards.create({ typeKey: 'tank', name: 'Undated' });
    await renderApp('/timeline', repos);
    const a = await screen.findByTestId(`timeline-bar-${abrams.id}-_none`);
    expect(a).toHaveClass('open-end');
    expect(a).toHaveClass('approx-start');
    expect(screen.getByTestId(`timeline-bar-${maus.id}-_none`)).toHaveClass('prototype');
    expect(screen.getByTestId('timeline-group-_none')).toHaveTextContent('Not set');
    expect(screen.getByText(/1 card has no service or prototype date/i)).toBeInTheDocument();
  });

  it('zooms with Ctrl+wheel even after the filters matched nothing for a while', async () => {
    const { repos, panther } = await withSamples();
    const none = { conditions: [{ kind: 'text', query: 'Zzzz' }], sort: { path: '$name', dir: 'asc' } };
    const { user } = await renderApp(`/timeline?q=${encodeURIComponent(JSON.stringify(none))}`, repos);
    expect(await screen.findByText(/no dated cards match/i)).toBeInTheDocument();
    await user.click(screen.getByTestId('nav-timeline'));
    const bar = await screen.findByTestId(`timeline-bar-${panther}-de_1933`);
    const before = widthOf(bar);
    fireEvent.wheel(screen.getByTestId('timeline-scroll'), { ctrlKey: true, deltaY: -100, clientX: 100 });
    await waitFor(() => expect(widthOf(screen.getByTestId(`timeline-bar-${panther}-de_1933`))).toBeGreaterThan(before));
  });

  it('links to the war list', async () => {
    const { repos } = await withSamples();
    const { user } = await renderApp('/timeline', repos);
    await user.click(await screen.findByTestId('timeline-edit-wars'));
    await waitFor(() => expect(screen.getByTestId('result-count')).toHaveTextContent('2 cards'));
  });

  it('is reachable from the sidebar', async () => {
    const { user } = await renderApp('/');
    await user.click(await screen.findByTestId('nav-timeline'));
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Timeline' })).toBeInTheDocument());
  });
});

describe('timeline view', () => {
  it('draws only the rows in view', () => {
    const data: TimelineData = {
      groups: [{ key: 'g', label: 'Group', bars: Array.from({ length: 2000 }, (_, i) => ({
        cardId: `c${i}`, name: `Card ${i}`, typeKey: 'tank', groupKey: 'g', start: { y: 1900 + (i % 100) }, end: { y: 2000 },
        openEnd: false, prototypeOnly: false, startApprox: false, endApprox: false,
      })) }],
      bands: [], span: { from: 1900, to: 2001 }, noDates: 0, capped: 0,
    };
    render(<MemoryRouter><TimelineView data={data} pxPerYear={6} thisYear={2026} /></MemoryRouter>);
    const drawn = screen.getAllByTestId(/^timeline-bar-/);
    expect(drawn.length).toBeGreaterThan(5);
    expect(drawn.length).toBeLessThan(200);
    expect(within(screen.getByTestId('timeline-group-g')).getByText('Group')).toBeInTheDocument();
  });
});

describe('timeline bars stay visible', () => {
  const bar = (id: string, start: number, openEnd: boolean) => ({
    cardId: id, name: `Card ${id}`, typeKey: 'tank', groupKey: 'g', start: { y: start }, end: openEnd ? null : { y: start + 30 },
    openEnd, prototypeOnly: false, startApprox: false, endApprox: false,
  });
  const data = (bars: ReturnType<typeof bar>[]): TimelineData => ({
    groups: [{ key: 'g', label: 'G', bars }], bands: [], span: { from: 1916, to: 2031 }, noDates: 0, capped: 0,
  });

  it('keeps a recent in-service bar wide enough and names it beside the bar when it is short', () => {
    render(<MemoryRouter><TimelineView data={data([bar('new', 2019, true), bar('old', 1950, true)])} pxPerYear={6} thisYear={2026} /></MemoryRouter>);
    const recent = screen.getByTestId('timeline-bar-new-g');
    expect(parseFloat(recent.style.width)).toBeGreaterThanOrEqual(60);
    expect(recent).not.toHaveClass('label-inside');
    expect(screen.getByTestId('timeline-bar-old-g')).toHaveClass('label-inside');
  });

  it('draws an open bar whose service entry is in the future one year wide', () => {
    render(<MemoryRouter><TimelineView data={data([bar('planned', 2029, true)])} pxPerYear={20.3} thisYear={2026} /></MemoryRouter>);
    expect(parseFloat(screen.getByTestId('timeline-bar-planned-g').style.width)).toBeGreaterThanOrEqual(20);
  });
});
