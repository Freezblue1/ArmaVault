import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import { renderApp } from './render';
import { makeTestRepos } from '../../helpers/test-db';
import { applyTheme, resolveTheme } from '../../../src/ui/theme';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  delete document.documentElement.dataset.theme;
});

/** A matchMedia stand-in whose dark preference can be flipped, telling its listeners. */
function fakeMedia(dark: boolean) {
  const listeners = new Set<(e: { matches: boolean }) => void>();
  const mql = {
    get matches() { return dark; },
    media: '(prefers-color-scheme: dark)',
    addEventListener: (_: string, l: (e: { matches: boolean }) => void) => listeners.add(l),
    removeEventListener: (_: string, l: (e: { matches: boolean }) => void) => listeners.delete(l),
  };
  vi.stubGlobal('matchMedia', vi.fn(() => mql));
  return { set(next: boolean) { dark = next; listeners.forEach((l) => l({ matches: next })); } };
}

describe('theme', () => {
  it('resolves system to the Windows preference', () => {
    expect(resolveTheme('system', true)).toBe('dark');
    expect(resolveTheme('system', false)).toBe('light');
    expect(resolveTheme('light', true)).toBe('light');
    expect(resolveTheme('dark', false)).toBe('dark');
  });

  it('applies the stored theme and switches from Settings', async () => {
    fakeMedia(false);
    const { repos } = await makeTestRepos();
    await repos.settings.setTheme('dark');
    const { user } = await renderApp('/settings', repos);
    await waitFor(() => expect(document.documentElement.dataset.theme).toBe('dark'));
    expect(screen.getByTestId('theme-dark')).toBeChecked();
    await user.click(screen.getByTestId('theme-light'));
    await waitFor(() => expect(document.documentElement.dataset.theme).toBe('light'));
    expect(await repos.settings.theme()).toBe('light');
    expect(screen.getByLabelText('Follow Windows')).toBe(screen.getByTestId('theme-system'));
  });

  it('follows Windows live when set to Follow Windows', async () => {
    const media = fakeMedia(false);
    const { repos } = await makeTestRepos();
    await renderApp('/settings', repos);
    expect(await screen.findByTestId('theme-system')).toBeChecked();
    await waitFor(() => expect(document.documentElement.dataset.theme).toBe('light'));
    media.set(true);
    await waitFor(() => expect(document.documentElement.dataset.theme).toBe('dark'));
  });

  it('does not flash the Windows theme before the stored choice loads', async () => {
    fakeMedia(true);
    const { repos } = await makeTestRepos();
    await repos.settings.setTheme('light');
    const seen: (string | null)[] = [];
    const obs = new MutationObserver((records) => records.forEach((r) => seen.push(r.oldValue)));
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'], attributeOldValue: true });
    await renderApp('/settings', repos);
    await waitFor(() => expect(document.documentElement.dataset.theme).toBe('light'));
    await screen.findByTestId('theme-light');
    obs.disconnect();
    expect([...seen, document.documentElement.dataset.theme]).not.toContain('dark');
  });

  it('still applies the theme when localStorage throws', async () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked'); });
    applyTheme('dark');
    expect(document.documentElement.dataset.theme).toBe('dark');
    fakeMedia(false);
    const { repos } = await makeTestRepos();
    await repos.settings.setTheme('light');
    await renderApp('/settings', repos);
    await waitFor(() => expect(document.documentElement.dataset.theme).toBe('light'));
  });

  it('keeps every colour in a theme token', () => {
    const css = readFileSync('src/ui/styles.css', 'utf8')
      .replace(/:root\s*\{[^}]*\}/, '')
      .replace(/:root\[data-theme="dark"\]\s*\{[^}]*\}/, '');
    const literals = css.match(/#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(/g) ?? [];
    expect(literals).toEqual([]);
    const graph = readFileSync('src/ui/graph/GraphCanvas.tsx', 'utf8');
    expect(graph.match(/#[0-9a-fA-F]{3,8}\b/g) ?? []).toEqual([]);
  });
});
