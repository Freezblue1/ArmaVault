import { UNIT_OVERRIDES, type OverridableQuantity, type UnitPrefs } from '../../core/units/prefs';
import { unitLabel } from '../../core/units/units';
import { useSetUnitPrefs, useUnitPrefs } from '../queries';

const QUANTITY_NAMES: Record<OverridableQuantity, string> = { power: 'Power', speed: 'Speed', force: 'Thrust', pressure: 'Ground pressure' };
const UNIT_NAMES: Record<string, string> = { hp_metric: 'hp (metric)', hp_mech: 'hp (mechanical)' };

/** Metric / imperial, plus a unit per quantity that overrides the system (design §7). */
export function UnitsSettings() {
  const prefs = useUnitPrefs();
  const save = useSetUnitPrefs();
  const update = (next: UnitPrefs) => save.mutate(next);

  const setOverride = (q: OverridableQuantity, unit: string) => {
    const overrides = { ...prefs.overrides };
    if (unit) overrides[q] = unit;
    else delete overrides[q];
    update({ ...prefs, overrides });
  };

  return (
    <section className="settings-section" aria-labelledby="units-title">
      <h2 id="units-title">Units</h2>
      <p>Values are stored in metric. This only changes how they are shown and typed.</p>
      <fieldset className="radio-row">
        <legend className="field-label">Unit system</legend>
        {(['metric', 'imperial'] as const).map((system) => (
          <label key={system}>
            <input type="radio" name="unit-system" data-testid={`units-system-${system}`} checked={prefs.system === system}
              onChange={() => update({ ...prefs, system })} />
            {' '}{system === 'metric' ? 'Metric' : 'Imperial'}
          </label>
        ))}
      </fieldset>
      <div className="settings-grid">
        {(Object.keys(UNIT_OVERRIDES) as OverridableQuantity[]).map((q) => (
          <label key={q} className="toolbar-field">
            {QUANTITY_NAMES[q]}
            <select className="input" data-testid={`units-override-${q}`} value={prefs.overrides[q] ?? ''}
              onChange={(e) => setOverride(q, e.target.value)}>
              <option value="">Follow metric/imperial</option>
              {UNIT_OVERRIDES[q].map((u) => <option key={u} value={u}>{UNIT_NAMES[u] ?? unitLabel(u)}</option>)}
            </select>
          </label>
        ))}
      </div>
      {save.error && <p className="field-error" role="alert">That did not save: {save.error.message}</p>}
    </section>
  );
}
