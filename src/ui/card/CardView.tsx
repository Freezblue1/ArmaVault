import { useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { LinkedPanel } from './LinkedPanel';
import { useToast } from './UndoToast';
import { useQueryClient } from '@tanstack/react-query';
import type { Card, CardType } from '../../core/domain/types';
import { TypeIcon } from '../icons';
import { invalidateCards, qk, useCard, useCardType, useChoices, useSetField, useUnitSystem } from '../queries';
import { useRepos } from '../repo-context';
import { Section } from './Section';

function useCollapsed(typeKey: string) {
  const storageKey = `armory.sections.${typeKey}`;
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>(() => {
    try {
      return JSON.parse(localStorage.getItem(storageKey) ?? '{}') as Record<string, boolean>;
    } catch {
      return {};
    }
  });
  const toggle = (groupKey: string) => {
    setCollapsed((prev) => {
      const next = { ...prev, [groupKey]: !prev[groupKey] };
      localStorage.setItem(storageKey, JSON.stringify(next));
      return next;
    });
  };
  return { collapsed, toggle };
}

function CardName(props: { card: Card }) {
  const repos = useRepos();
  const client = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(props.card.name);

  const commit = async () => {
    setEditing(false);
    if (text.trim() === props.card.name) return;
    const card = await repos.cards.rename(props.card.id, text);
    client.setQueryData(qk.card(card.id), card);
    await invalidateCards(client);
  };

  if (editing) {
    return (
      <input
        className="input card-name-input"
        data-testid="card-name-input"
        aria-label="Card name"
        autoFocus
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => void commit()}
        onKeyDown={(e) => {
          if (e.key === 'Enter') void commit();
          if (e.key === 'Escape') {
            setText(props.card.name);
            setEditing(false);
          }
        }}
      />
    );
  }
  return (
    <h1
      className="card-name"
      data-testid="card-name"
      tabIndex={0}
      title="Click to rename"
      onClick={() => {
        setText(props.card.name);
        setEditing(true);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          setText(props.card.name);
          setEditing(true);
        }
      }}
    >
      {props.card.name}
    </h1>
  );
}

function DeleteButton(props: { card: Card }) {
  const repos = useRepos();
  const client = useQueryClient();
  const navigate = useNavigate();
  const toast = useToast();
  const { id, name } = props.card;
  const remove = async () => {
    await repos.cards.softDelete(id);
    await invalidateCards(client);
    void navigate('/');
    toast.show({
      message: `Deleted “${name}”.`,
      actionLabel: 'Undo',
      onAction: async () => {
        await repos.cards.restore(id);
        await invalidateCards(client);
        void navigate(`/card/${id}`);
      },
    });
  };
  return (
    <button type="button" className="btn btn-quiet btn-danger" data-testid="delete-card" onClick={() => void remove()}>
      Delete card
    </button>
  );
}

function CardBody(props: { card: Card; type: CardType }) {
  const { card, type } = props;
  const unitSystem = useUnitSystem();
  const setField = useSetField(card.id);
  const nations = useChoices('nations').data ?? [];
  const { collapsed, toggle } = useCollapsed(type.key);
  const [hideEmpty, setHideEmpty] = useState(false);
  const cardNations = (card.data.nations?.v as string[] | undefined) ?? [];
  const nickname = typeof card.data.nickname?.v === 'string' ? card.data.nickname.v : null;

  return (
    <div className="card-layout">
      <article className="card-view" aria-label={card.name}>
        <header className="card-header">
          <div>
            <CardName key={card.id} card={card} />
            <div className="card-meta">
              <span className="card-meta-item"><TypeIcon icon={type.icon} />{type.name}</span>
              {nickname && <span className="card-meta-item">“{nickname}”</span>}
              {cardNations.map((n) => (
                <span className="card-meta-item" key={n}>{nations.find((x) => x.key === n)?.label ?? n}</span>
              ))}
            </div>
          </div>
          <div className="card-tools">
            <button type="button" className="btn btn-quiet" data-testid="toggle-hide-empty" aria-pressed={hideEmpty}
              onClick={() => setHideEmpty((h) => !h)}>
              Hide empty fields
            </button>
            <DeleteButton card={card} />
          </div>
        </header>
        <div className="gallery-strip">Photos and drawings will appear here once image support arrives.</div>
        {type.groups.map((g) => (
          <Section
            key={g.key}
            group={g}
            card={card}
            unitSystem={unitSystem}
            hideEmpty={hideEmpty}
            collapsed={Boolean(collapsed[g.key])}
            onToggle={() => toggle(g.key)}
            onFieldChange={async (key, value) => {
              await setField.mutateAsync({ key, value });
            }}
          />
        ))}
      </article>
      <LinkedPanel cardId={card.id} />
    </div>
  );
}

export function CardView() {
  const { id = '' } = useParams();
  const card = useCard(id);
  const type = useCardType(card.data?.typeKey);
  if (card.isPending) return null;
  if (!card.data) return <p className="empty-main">This card no longer exists. Pick another from the list.</p>;
  if (!type.data) return null;
  return <CardBody key={card.data.id} card={card.data} type={type.data} />;
}
