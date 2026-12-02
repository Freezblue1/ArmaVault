import { Link } from 'react-router';
import type { LibraryItem } from '../../core/search/query-types';
import { TypeIcon } from '../icons';
import { useCardTypes } from '../queries';

export function GridView(props: { items: LibraryItem[] }) {
  const types = useCardTypes().data ?? [];
  return (
    <ul className="grid-view">
      {props.items.map((item) => {
        const type = types.find((t) => t.key === item.typeKey);
        return (
          <li key={item.id}>
            <Link to={`/card/${item.id}`} className="tile" data-testid={`grid-card-${item.id}`}>
              <span className="tile-name">{item.name}</span>
              <span className="tile-meta"><TypeIcon icon={type?.icon ?? ''} /> {type?.name}</span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
