import { useQuery } from '@tanstack/react-query';
import type { CardType } from '../../../core/domain/types';
import { useRepos } from '../../repo-context';
import { useCardTypes } from '../../queries';
import { kindSummary } from './FieldList';

/** How a card of this type is laid out: sections and visible fields, in order (no live editors). */
export function TypePreview(props: { type: CardType }) {
  const repos = useRepos();
  const types = useCardTypes().data ?? [];
  const lists = useQuery({ queryKey: ['choices', 'lists'], queryFn: () => repos.choices.lists() });
  const listName = (k: string) => lists.data?.find((l) => l.key === k)?.name ?? k;
  const typeName = (k: string) => types.find((t) => t.key === k)?.name ?? k;
  return (
    <div className="type-preview" data-testid="type-preview">
      {props.type.groups.map((g) => (
        <section key={g.key} className="preview-section">
          <h3>{g.label}</h3>
          <dl>
            {g.fields.filter((f) => !f.hidden).map((f) => (
              <div key={f.id} className="preview-field">
                <dt>{f.label}</dt>
                <dd className="hint">{kindSummary(f, listName, typeName)}</dd>
              </div>
            ))}
          </dl>
          {g.fields.every((f) => f.hidden) && <p className="hint">No fields shown.</p>}
        </section>
      ))}
    </div>
  );
}
