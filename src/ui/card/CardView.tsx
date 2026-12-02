import { useParams } from 'react-router';
import { useCard } from '../queries';

export function CardView() {
  const { id = '' } = useParams();
  const card = useCard(id);
  if (card.isPending) return null;
  if (!card.data) return <p className="empty-main">This card no longer exists.</p>;
  return (
    <article className="card-view">
      <h1 className="card-name" data-testid="card-name">{card.data.name}</h1>
    </article>
  );
}
