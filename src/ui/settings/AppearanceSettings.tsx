import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ThemeChoice } from '../../core/repo';
import { settingsKeys } from '../queries';
import { useRepos } from '../repo-context';
import { useThemeChoice } from '../theme';

const CHOICES: { value: ThemeChoice; label: string }[] = [
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
  { value: 'system', label: 'Follow Windows' },
];

/** Light, dark, or whatever Windows uses (design §8). */
export function AppearanceSettings() {
  const repos = useRepos();
  const client = useQueryClient();
  const choice = useThemeChoice();
  const save = useMutation<void, Error, ThemeChoice>({
    mutationFn: (theme) => repos.settings.setTheme(theme),
    onSuccess: () => client.invalidateQueries({ queryKey: settingsKeys.theme }),
  });

  return (
    <section className="settings-section" aria-labelledby="appearance-title">
      <h2 id="appearance-title">Appearance</h2>
      <fieldset className="radio-row">
        <legend className="field-label">Theme</legend>
        {CHOICES.map((c) => (
          <label key={c.value}>
            <input type="radio" name="theme" data-testid={`theme-${c.value}`} checked={choice === c.value}
              onChange={() => save.mutate(c.value)} />
            {' '}{c.label}
          </label>
        ))}
      </fieldset>
      {save.error && <p className="field-error" role="alert">That did not save: {save.error.message}</p>}
    </section>
  );
}
