import { useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { formatFuzzy } from '../../core/domain/fuzzy-date';
import type { ChoiceConfig, FieldDef, FieldValue, FuzzyDate, NumberConfig, ReferenceConfig } from '../../core/domain/types';
import { formatQuantity } from '../../core/units/format';
import { displayUnit, type UnitPrefs } from '../../core/units/prefs';
import type { Candidate } from '../../core/wiki/candidates';
import { linkColumn, type Choices, type ImportPlan, type PlanRow } from '../../core/wiki/importer';
import { useToast } from '../card/UndoToast';
import { invalidateSources } from '../citations/citations';
import { invalidateCards, useCardLabel, useCardType, useChoiceLabels, useUnitPrefs } from '../queries';
import { useRepos } from '../repo-context';
import { PictureStrip } from './PictureStrip';
import { importedText, wikiErrorText } from './useWikiImport';

type RowState = { tick: boolean; pick: number; create: Set<string> };

const ORIGIN = { wikipedia: 'spec box', wikidata: 'Wikidata' } as const;

function numberText(si: number, def: FieldDef | undefined, units: UnitPrefs): string {
  if (!def || def.kind !== 'number') return String(si);
  const cfg = def.config as NumberConfig;
  return formatQuantity(si, displayUnit(cfg, units), cfg.precision);
}

/** A candidate's value as the owner would see it on the card. */
function candidateText(c: Candidate, def: FieldDef | undefined, units: UnitPrefs): string {
  switch (c.kind) {
    case 'number': return numberText(c.si, def, units);
    case 'date': return formatFuzzy(c.date);
    case 'text': return c.text;
    case 'labels': return c.labels.join(', ');
    case 'rows': return c.rows.map((r) => `${r.count && r.count > 1 ? `${r.count} × ` : ''}${r.link?.text ?? ''}`).join(', ');
  }
}

const optionText = (c: Candidate, def: FieldDef | undefined, units: UnitPrefs) =>
  [candidateText(c, def, units), c.note, ORIGIN[c.origin]].filter(Boolean).join(' · ');

function CurrentValue(props: { value: FieldValue | undefined; def: FieldDef | undefined; units: UnitPrefs; labels: Record<string, string> }) {
  const { value, def } = props;
  if (!value || value.v === null || value.v === undefined) return <>—</>;
  const v = value.v;
  if (typeof v === 'number') return <>{numberText(v, def, props.units)}</>;
  if (typeof v === 'object' && !Array.isArray(v) && typeof (v as FuzzyDate).y === 'number') return <>{formatFuzzy(v as FuzzyDate)}</>;
  if (def?.kind === 'choice') return <>{(Array.isArray(v) ? v : [v]).map((k) => props.labels[String(k)] ?? String(k)).join(', ')}</>;
  if (def?.kind === 'rows' && Array.isArray(v)) return <>{v.length} {v.length === 1 ? 'row' : 'rows'}</>;
  return <>{Array.isArray(v) ? v.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(', ') : typeof v === 'string' ? v : JSON.stringify(v)}</>;
}

function LinkedName(props: { id: string }) {
  const label = useCardLabel(props.id).data;
  return <>{label?.name ?? '…'}</>;
}

function TargetTypeName(props: { typeKey: string | undefined }) {
  return <>{useCardType(props.typeKey).data?.name ?? 'linked'}</>;
}

/** The review screen (Round C design §8): nothing is written until Apply. */
export function ReviewScreen(props: { plan: ImportPlan; onCancel: () => void; onDone: (cardId: string) => void; onOtherArticle?: () => void }) {
  const { plan } = props;
  const repos = useRepos();
  const client = useQueryClient();
  const toast = useToast();
  const units = useUnitPrefs();
  const type = useCardType(plan.typeKey).data;
  const defs = useMemo(() => new Map((type?.groups ?? []).flatMap((g) => g.fields).map((f) => [f.key, f])), [type]);
  const listKeys = useMemo(
    () => plan.rows.flatMap((r) => {
      const d = defs.get(r.fieldKey);
      return d?.kind === 'choice' ? [repos.choices.listKeyFor(d, plan.typeKey)] : [];
    }),
    [plan, defs, repos],
  );
  const labels = useChoiceLabels(listKeys).data ?? {};
  const isNew = 'typeKey' in plan.target;
  const [name, setName] = useState(plan.name);
  const [rows, setRows] = useState<Record<string, RowState>>(() =>
    Object.fromEntries(plan.rows.map((r) => [r.fieldKey, { tick: r.tick, pick: r.pick, create: new Set<string>() }])),
  );
  const [pictures, setPictures] = useState<Set<string>>(() => new Set(plan.pictures.filter((p) => p.tick).map((p) => p.file)));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const set = (key: string, patch: Partial<RowState>) => setRows((s) => ({ ...s, [key]: { ...s[key]!, ...patch } }));
  const linksOf = (r: PlanRow) => r.perCandidate[rows[r.fieldKey]!.pick]?.links;
  const applies = (r: PlanRow) => {
    const st = rows[r.fieldKey]!;
    if (!st.tick) return false;
    const links = linksOf(r);
    return !links || links.some((l) => l.cardId || st.create.has(l.title));
  };
  const count = plan.rows.filter(applies).length;

  const apply = async () => {
    setBusy(true);
    setError(null);
    const choices: Choices = {
      ...(isNew ? { name: name.trim() || plan.name } : {}),
      rows: plan.rows.map((r) => ({ fieldKey: r.fieldKey, tick: rows[r.fieldKey]!.tick, pick: rows[r.fieldKey]!.pick, createLinks: [...rows[r.fieldKey]!.create] })),
      pictures: plan.pictures.filter((p) => pictures.has(p.file)).map((p) => p.file),
    };
    try {
      const res = await repos.wiki.apply(plan, choices);
      await Promise.all([invalidateCards(client), invalidateSources(client)]);
      report(res.cardId, res.values, res.pictures);
      props.onDone(res.cardId);
    } catch (e) {
      setError(wikiErrorText(e));
      setBusy(false);
    }
  };

  const report = (cardId: string, values: number, pics: { file: string; ok: boolean }[]) => {
    const ok = pics.filter((p) => p.ok).length;
    const failed = pics.filter((p) => !p.ok).map((p) => p.file);
    const message = importedText(values, ok, plan.article.title);
    if (!failed.length) return toast.show({ message });
    toast.show({
      message: `${message} ${failed.length} ${failed.length === 1 ? 'picture' : 'pictures'} couldn’t be downloaded`,
      actionLabel: 'Retry',
      actionTestId: 'picture-retry',
      onAction: async () => {
        const again = await repos.wiki.retryPictures(plan, cardId, failed);
        await invalidateCards(client);
        report(cardId, 0, again);
      },
    });
  };

  const sections: { label: string; rows: PlanRow[] }[] = [];
  for (const r of plan.rows) {
    const last = sections[sections.length - 1];
    if (last?.label === r.section) last.rows.push(r);
    else sections.push({ label: r.section, rows: [r] });
  }

  return (
    <div className="review" data-testid="wiki-review">
      <header className="review-head">
        <h1>Import from “{plan.article.title}”</h1>
        <span className="review-sub">
          en.wikipedia.org{plan.entity ? ` · Wikidata ${plan.entity.id}` : ''}
          {props.onOtherArticle && (
            <>
              {' · '}
              <button type="button" className="btn btn-quiet" data-testid="review-other-article" onClick={props.onOtherArticle} disabled={busy}>
                Different article…
              </button>
            </>
          )}
        </span>
        <button type="button" className="btn" data-testid="review-cancel" onClick={props.onCancel} disabled={busy}>Cancel</button>
        <button type="button" className="btn btn-primary" data-testid="review-apply" onClick={() => void apply()}
          disabled={busy || (count === 0 && pictures.size === 0)}>
          Apply {count}
        </button>
      </header>
      {error && <p className="field-error" role="alert" data-testid="review-error">{error}</p>}
      {isNew && (
        <label className="field-label">
          Name <input className="input" data-testid="review-name" value={name} onChange={(e) => setName(e.target.value)} />
        </label>
      )}
      {sections.map((s) => (
        <section key={s.label}>
          <h2 className="review-section">{s.label}</h2>
          <table className="review-table">
            <tbody>
              {s.rows.map((r) => {
                const def = defs.get(r.fieldKey);
                const st = rows[r.fieldKey]!;
                const cand = r.candidates[st.pick]!;
                const info = r.perCandidate[st.pick] ?? {};
                const col = def ? linkColumn(def) : null;
                const target = (col?.config as ReferenceConfig | undefined)?.targetTypes[0];
                const links = info.links ?? [];
                const linkList = (
                  <ul className="review-links">
                    {links.map((l, i) => (
                      <li key={l.title}>
                        {l.text}{' '}
                        {l.cardId ? (
                          <span className="review-tag">→ your card “<LinkedName id={l.cardId} />”</span>
                        ) : (
                          <label className="review-tag">
                            <input type="checkbox" data-testid={`review-link-create-${r.fieldKey}-${i}`} checked={st.create.has(l.title)}
                              onChange={(e) => {
                                const next = new Set(st.create);
                                if (e.target.checked) next.add(l.title);
                                else next.delete(l.title);
                                set(r.fieldKey, { create: next });
                              }} />
                            → new <TargetTypeName typeKey={target} /> card
                          </label>
                        )}
                      </li>
                    ))}
                  </ul>
                );
                return (
                  <tr key={r.fieldKey} data-testid={`review-row-${r.fieldKey}`} data-status={r.status}>
                    <td>
                      <label>
                        <input type="checkbox" data-testid={`review-tick-${r.fieldKey}`} checked={st.tick}
                          onChange={(e) => set(r.fieldKey, { tick: e.target.checked })} />{' '}
                        {r.label}
                      </label>
                    </td>
                    <td className="review-current"><CurrentValue value={r.current} def={def} units={units} labels={labels[listKeyOf(def, plan.typeKey, repos)] ?? {}} /></td>
                    <td>
                      {r.candidates.length > 1 ? (
                        <select className="input" data-testid={`review-pick-${r.fieldKey}`} aria-label={`${r.label}: value to import`}
                          value={st.pick} onChange={(e) => set(r.fieldKey, { pick: Number(e.target.value) })}>
                          {r.candidates.map((c, i) => <option key={i} value={i}>{optionText(c, def, units)}</option>)}
                        </select>
                      ) : cand.kind !== 'rows' ? (
                        <span>{[candidateText(cand, def, units), cand.note].filter(Boolean).join(' · ')}</span>
                      ) : null}
                      {info.choice?.created.map((c) => <span key={c} className="review-new"> + “{c}” is new</span>)}
                      {links.length > 5 ? (
                        <details>
                          <summary>{links.length} {r.fieldKey === 'engagements' ? 'conflicts' : 'items'} ▸</summary>
                          {linkList}
                        </details>
                      ) : links.length ? linkList : null}
                    </td>
                    <td className="review-tag">{r.candidates.length > 1 ? '' : ORIGIN[cand.origin]}{r.status === 'differs' ? ' ← differs' : ''}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>
      ))}
      <div className="review-foot">
        {plan.same > 0 && <p className="hint" data-testid="review-same">{plan.same} {plan.same === 1 ? 'value' : 'values'} already match</p>}
        {plan.also.length > 0 && (
          <details data-testid="review-also">
            <summary>Also in the article ({plan.also.length}) ▸</summary>
            <dl>
              {plan.also.map((a) => (
                <div key={a.label}><dt>{a.label}</dt><dd>{a.text}</dd></div>
              ))}
            </dl>
          </details>
        )}
        {plan.pictures.length > 0 && (
          <PictureStrip pictures={plan.pictures} ticked={pictures} onToggle={(file) => setPictures((s) => {
            const next = new Set(s);
            if (next.has(file)) next.delete(file);
            else next.add(file);
            return next;
          })} />
        )}
      </div>
    </div>
  );
}

function listKeyOf(def: FieldDef | undefined, typeKey: string, repos: ReturnType<typeof useRepos>): string {
  if (def?.kind !== 'choice') return '';
  const cfg = def.config as ChoiceConfig;
  return cfg.list || cfg.listByType ? repos.choices.listKeyFor(def, typeKey) : '';
}
