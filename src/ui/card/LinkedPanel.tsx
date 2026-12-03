import { Link } from 'react-router';
import type { RefLink } from '../../core/repo';
import { TypeIcon } from '../icons';
import { useCardTypes, useRefs } from '../queries';

function groupBy(links: RefLink[], keyOf: (l: RefLink) => string): [string, RefLink[]][] {
  const map = new Map<string, RefLink[]>();
  for (const l of links) map.set(keyOf(l), [...(map.get(keyOf(l)) ?? []), l]);
  return [...map.entries()];
}

/** Cards this card points to (by field) and cards that point here. Relations join it in phase 3. */
export function LinkedPanel(props: { cardId: string }) {
  const refs = useRefs(props.cardId).data;
  const types = useCardTypes().data ?? [];
  const typeOf = (key: string) => types.find((t) => t.key === key);
  if (!refs) return <section className="linked-panel" data-testid="linked-panel" aria-label="Linked cards" />;

  const outgoing = groupBy(refs.outgoing, (l) => l.fieldLabel);
  const incoming = groupBy(refs.incoming, (l) => `${typeOf(l.cardTypeKey)?.namePlural ?? l.cardTypeKey} via ${l.fieldLabel}`);

  return (
    <section className="linked-panel" data-testid="linked-panel" aria-label="Linked cards">
      <h3 className="related-heading">Links</h3>
      {outgoing.length === 0 && incoming.length === 0 && (
        <p className="linked-empty">No links yet. Pick a gun, engine or conflict in this card’s fields and it will show up here.</p>
      )}
      {outgoing.map(([label, links]) => (
        <div role="group" aria-label={label} key={`out:${label}`}>
          <h3>{label}</h3>
          <ul>
            {links.map((l) => (
              <li key={l.targetId}>
                <Link to={`/card/${l.targetId}`} className={`ref-link${l.targetDeleted ? ' deleted' : ''}`}>
                  <TypeIcon icon={typeOf(l.targetTypeKey)?.icon ?? ''} />
                  {l.targetDeleted ? `${l.targetName} (deleted)` : l.targetName}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      ))}
      {incoming.length > 0 && <h3 className="related-heading">Linked from</h3>}
      {incoming.map(([label, links]) => (
        <div role="group" aria-label={label} key={`in:${label}`}>
          <h3>{label}</h3>
          <ul>
            {links.map((l) => (
              <li key={l.cardId}>
                <Link to={`/card/${l.cardId}`} className="ref-link">
                  <TypeIcon icon={typeOf(l.cardTypeKey)?.icon ?? ''} />
                  {l.cardName}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </section>
  );
}
