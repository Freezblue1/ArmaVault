import { useCallback, useMemo, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router';
import { useInlineEdit, type Parsed } from '../fields/useInlineEdit';
import { RelatedPanel } from './RelatedPanel';
import { AddToCollection, CardTags } from './CardTags';
import { useToast } from './UndoToast';
import { useQueryClient } from '@tanstack/react-query';
import type { Card, CardType, FieldValue } from '../../core/domain/types';
import { TypeIcon } from '../icons';
import { invalidateCards, qk, useCard, useCardType, useChoices, useSetField, useUnitPrefs } from '../queries';
import { useRepos } from '../repo-context';
import { Section } from './Section';
import { Gallery } from '../gallery/Gallery';
import { citationNumbers } from '../../core/citations/cites';
import { importableKeys } from '../../core/wiki/candidates';
import { CiteNumbers } from '../citations/citations';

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

/** Rename in place: same save rules as fields (debounced, saved on close, Escape reverts). */
function CardName(props: { card: Card }) {
  const repos = useRepos();
  const client = useQueryClient();
  const { id, name } = props.card;
  const format = useCallback((v: FieldValue | undefined) => (typeof v?.v === 'string' ? v.v : ''), []);
  const parse = useCallback((t: string): Parsed => ({ ok: true, value: { v: t } }), []);
  const onChange = useCallback(
    async (v: FieldValue | undefined) => {
      const card = await repos.cards.rename(id, typeof v?.v === 'string' ? v.v : '');
      client.setQueryData(qk.card(card.id), card);
      await invalidateCards(client);
    },
    [repos, client, id],
  );
  const edit = useInlineEdit({ value: { v: name }, format, parse, onChange });

  if (edit.editing) {
    return (
      <div>
        <input
          className="input card-name-input"
          data-testid="card-name-input"
          aria-label="Card name"
          autoFocus
          value={edit.text}
          onChange={(e) => edit.setText(e.target.value)}
          onBlur={() => void edit.commit()}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              void edit.commit();
            } else if (e.key === 'Escape') {
              e.preventDefault();
              edit.cancel();
            }
          }}
        />
        {edit.error && <p className="field-error" role="alert">{edit.error}</p>}
      </div>
    );
  }
  return (
    <h1
      className="card-name"
      data-testid="card-name"
      tabIndex={0}
      title="Click to rename"
      onClick={edit.start}
      onKeyDown={(e) => {
        if (e.key === 'Enter') edit.start();
      }}
    >
      {name}
    </h1>
  );
}

/** Goes back to wherever the card was opened from (the library keeps its filters in the URL). */
function BackButton() {
  const navigate = useNavigate();
  const location = useLocation();
  return (
    <button type="button" className="btn btn-quiet" data-testid="back-to-library"
      onClick={() => void (location.key !== 'default' ? navigate(-1) : navigate('/'))}>
      Back
    </button>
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

/** Only types with a field the import can fill offer it (Round C design §5). */
function canImportWiki(type: CardType): boolean {
  const keys = importableKeys();
  return type.groups.some((g) => g.fields.some((f) => !f.hidden && keys.has(f.key)));
}

function CardBody(props: { card: Card; type: CardType }) {
  const { card, type } = props;
  const navigate = useNavigate();
  const units = useUnitPrefs();
  const setField = useSetField(card.id);
  const nations = useChoices('nations').data ?? [];
  const { collapsed, toggle } = useCollapsed(type.key);
  const [hideEmpty, setHideEmpty] = useState(false);
  const cardNations = (card.data.nations?.v as string[] | undefined) ?? [];
  const nickname = typeof card.data.nickname?.v === 'string' ? card.data.nickname.v : null;
  const citeNumbers = useMemo(() => citationNumbers(type, card.data), [type, card.data]);

  return (
    <CiteNumbers.Provider value={citeNumbers}>
    <div className="card-layout">
      <article className="card-view" aria-label={card.name}>
        <header className="card-header">
          {card.cover && <img className="card-cover" data-testid="card-cover" src={card.cover.thumb} alt="" />}
          <div className="card-header-main">
            <CardName key={card.id} card={card} />
            <div className="card-meta">
              <span className="card-meta-item"><TypeIcon icon={type.icon} />{type.name}</span>
              {nickname && <span className="card-meta-item">“{nickname}”</span>}
              {cardNations.map((n) => (
                <span className="card-meta-item" key={n}>{nations.find((x) => x.key === n)?.label ?? n}</span>
              ))}
            </div>
            <CardTags cardId={card.id} />
          </div>
          <div className="card-tools">
            <BackButton />
            <AddToCollection cardId={card.id} />
            <CompareWith cardId={card.id} />
            <button type="button" className="btn btn-quiet" data-testid="toggle-hide-empty" aria-pressed={hideEmpty}
              onClick={() => setHideEmpty((h) => !h)}>
              Hide empty fields
            </button>
            {canImportWiki(type) && (
              <button type="button" className="btn btn-quiet" data-testid="card-import-wiki" onClick={() => void navigate(`/import/wiki?card=${card.id}`)}>
                Import from Wikipedia…
              </button>
            )}
            <button type="button" className="btn btn-quiet" data-testid="card-edit-type" onClick={() => void navigate(`/settings/types/${type.key}`)}>
              Edit {type.name} fields…
            </button>
            <DeleteButton card={card} />
          </div>
        </header>
        <Gallery cardId={card.id} cardName={card.name} />
        {type.groups.map((g) => (
          <Section
            key={g.key}
            group={g}
            card={card}
            units={units}
            hideEmpty={hideEmpty}
            collapsed={Boolean(collapsed[g.key])}
            onToggle={() => toggle(g.key)}
            onFieldChange={async (key, value) => {
              await setField.mutateAsync({ key, value });
            }}
          />
        ))}
      </article>
      <RelatedPanel cardId={card.id} cardName={card.name} />
    </div>
    </CiteNumbers.Provider>
  );
}

function CompareWith(props: { cardId: string }) {
  const navigate = useNavigate();
  return (
    <button type="button" className="btn btn-quiet" data-testid="card-compare"
      onClick={() => void navigate(`/compare?cards=${props.cardId}`, { state: { focusAdd: true } })}>
      Compare with…
    </button>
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
