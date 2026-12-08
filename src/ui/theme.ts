import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { ThemeChoice } from '../core/repo';
import { useRepos } from './repo-context';
import { settingsKeys } from './queries';

export type ThemeMode = 'light' | 'dark';

/** Where the chosen theme is mirrored so index.html can apply it before the first paint. */
export const THEME_STORAGE_KEY = 'armory.theme';
const DARK_QUERY = '(prefers-color-scheme: dark)';

export function resolveTheme(choice: ThemeChoice, prefersDark: boolean): ThemeMode {
  return choice === 'system' ? (prefersDark ? 'dark' : 'light') : choice;
}

/** Sets the page's theme; the localStorage mirror is best-effort. */
export function applyTheme(mode: ThemeMode): void {
  document.documentElement.dataset.theme = mode;
  try {
    localStorage.setItem(THEME_STORAGE_KEY, mode);
  } catch {
    // Storage blocked: the theme still applies, the next start just paints light first.
  }
}

const media = (): MediaQueryList | null => (typeof window.matchMedia === 'function' ? window.matchMedia(DARK_QUERY) : null);

/** Whether Windows asks for dark, kept up to date. */
function usePrefersDark(): boolean {
  const [dark, setDark] = useState(() => media()?.matches ?? false);
  useEffect(() => {
    const mql = media();
    if (!mql) return;
    const onChange = (e: { matches: boolean }) => setDark(e.matches);
    setDark(mql.matches);
    mql.addEventListener('change', onChange);
    return () => mql.removeEventListener('change', onChange);
  }, []);
  return dark;
}

/** The stored theme choice; undefined until loaded. */
function useStoredTheme(): ThemeChoice | undefined {
  const repos = useRepos();
  return useQuery({ queryKey: settingsKeys.theme, queryFn: () => repos.settings.theme() }).data;
}

/** The stored theme choice; Follow Windows until loaded. */
export function useThemeChoice(): ThemeChoice {
  return useStoredTheme() ?? 'system';
}

/**
 * Keeps the page's theme in step with the setting and, on Follow Windows, with Windows. Nothing is
 * applied until the setting has loaded, so the theme index.html painted is not overridden by a guess.
 */
export function useThemeSync(): void {
  const choice = useStoredTheme();
  const prefersDark = usePrefersDark();
  const mode = choice ? resolveTheme(choice, prefersDark) : undefined;
  useEffect(() => {
    if (mode) applyTheme(mode);
  }, [mode]);
}
