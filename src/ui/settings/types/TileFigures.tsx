import type { CardType } from '../../../core/domain/types';
import { DEFAULT_TILE_FIELDS, MAX_TILE_FIELDS, TILE_LABELS, tilePaths } from '../../../core/library/tiles';
import { useRepos } from '../../repo-context';
import { useIndexedPaths } from '../../queries';
import { useEdit } from './useEdit';

/** Up to three figures shown on this type's library tiles (spec §9.2). "—" leaves a slot empty. */
export function TileFigures(props: { type: CardType }) {
  const { type } = props;
  const repos = useRepos();
  const { run, error } = useEdit();
  const paths = useIndexedPaths([type.key]).data ?? [];
  const special = (DEFAULT_TILE_FIELDS[type.key] ?? []).filter((p) => p.startsWith('$')).map((p) => ({ path: p, label: TILE_LABELS[p] ?? p }));
  const options = [...special, ...paths.filter((p) => p.kind === 'number' || p.kind === 'date' || p.kind === 'choice')];
  const current = tilePaths(type);
  const slots = Array.from({ length: MAX_TILE_FIELDS }, (_, i) => current[i] ?? '');
  const pick = (i: number, path: string) => {
    const next = slots.map((s, j) => (j === i ? path : s)).filter(Boolean);
    void run(() => repos.typeEdit.updateType(type.key, { tileFields: next }));
  };
  return (
    <section className="tile-figures" aria-label="Tile figures">
      <span className="hint">Tile figures</span>
      {slots.map((value, i) => (
        <select key={i} className="input" data-testid={`tile-figure-${i}`} aria-label={`Tile figure ${i + 1}`} value={value}
          onChange={(e) => pick(i, e.target.value)}>
          <option value="">—</option>
          {value && !options.some((o) => o.path === value) && <option value={value}>{value} (not available)</option>}
          {options.map((o) => <option key={o.path} value={o.path}>{o.label}</option>)}
        </select>
      ))}
      {error && <p className="field-error" role="alert">{error}</p>}
    </section>
  );
}
