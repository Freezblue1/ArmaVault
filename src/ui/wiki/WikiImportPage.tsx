import { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { titleFrom, type SearchHit } from '../../core/wiki/client';
import type { ImportPlan, Target } from '../../core/wiki/importer';
import { useRepos } from '../repo-context';
import { ArticleSearch } from './ArticleSearch';
import { ReviewScreen } from './ReviewScreen';
import { wikiErrorText } from './useWikiImport';

type View =
  | { kind: 'search' }
  | { kind: 'reading'; title: string }
  | { kind: 'error'; message: string; retry: (() => void) | null }
  | { kind: 'disambig'; links: string[] }
  | { kind: 'existing'; cardId: string; name: string; title: string }
  | { kind: 'review'; plan: ImportPlan };

/**
 * `/import/wiki?card=<id>` imports into a card; `/import/wiki?type=<key>&q=<name>` starts a new
 * card (Round C design §5–6). Finds the article, reads it, then hands the plan to the review.
 */
export function WikiImportPage() {
  const repos = useRepos();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const cardId = params.get('card');
  const typeKey = params.get('type');
  const target: Target | null = cardId ? { cardId } : typeKey ? { typeKey } : null;
  const [query, setQuery] = useState(params.get('q') ?? '');
  const [hits, setHits] = useState<SearchHit[] | null>(null);
  const [view, setView] = useState<View>({ kind: 'search' });
  const run = useRef(0);

  const search = (q: string) => {
    const token = ++run.current;
    if (!q.trim()) return;
    setView({ kind: 'reading', title: q.trim() });
    repos.wiki.search(q.trim()).then(
      (h) => {
        if (token !== run.current) return;
        setHits(h);
        setView({ kind: 'search' });
      },
      (e: unknown) => token === run.current && setView({ kind: 'error', message: wikiErrorText(e), retry: () => search(q) }),
    );
  };

  const read = (title: string, into: Target | null = target) => {
    if (!into) return;
    const token = ++run.current;
    setView({ kind: 'reading', title });
    repos.wiki.read(into, title).then(
      async (p) => {
        if (token !== run.current) return;
        if ('error' in p) {
          if (p.error === 'disambiguation') setView({ kind: 'disambig', links: p.links ?? [] });
          else setView({ kind: 'error', retry: null, message: p.error === 'nothing' ? 'Nothing to import from this article.' : `No article called “${titleFrom(title)}”.` });
          return;
        }
        if ('typeKey' in into && p.existingCardId) {
          const existing = await repos.cards.get(p.existingCardId);
          if (token !== run.current) return;
          setView({ kind: 'existing', cardId: p.existingCardId, name: existing?.name ?? p.name, title: p.article.title });
          return;
        }
        setView({ kind: 'review', plan: p });
      },
      (e: unknown) => token === run.current && setView({ kind: 'error', message: wikiErrorText(e), retry: () => read(title, into) }),
    );
  };

  useEffect(() => {
    let live = true;
    void (async () => {
      if (cardId) {
        const url = await repos.wiki.citedArticle(cardId);
        if (!live) return;
        if (url) return read(url);
        const card = await repos.cards.get(cardId);
        if (!live || !card) return;
        setQuery(card.name);
        search(card.name);
      } else if (query.trim()) {
        search(query);
      }
    })();
    return () => {
      live = false;
      run.current++;
    };
    // Runs once per page; later searches are started by the owner.
  }, [cardId, typeKey]);

  const back = () => void navigate(cardId ? `/card/${cardId}` : '/');
  if (!target) return <p className="empty-main">Pick a card or a type to import into.</p>;

  if (view.kind === 'review') {
    const other = () => {
      const q = query.trim() || view.plan.name;
      setQuery(q);
      search(q);
    };
    return <ReviewScreen plan={view.plan} onCancel={back} onDone={(id) => void navigate(`/card/${id}`)} onOtherArticle={other} />;
  }

  return (
    <div className="library wiki-import">
      <header className="library-head">
        <h1 className="library-title">Import from Wikipedia</h1>
        <button type="button" className="btn" onClick={back}>Cancel</button>
      </header>
      <ArticleSearch
        query={query}
        onQuery={setQuery}
        hits={hits}
        busy={view.kind === 'reading'}
        onSearch={() => search(query)}
        onPick={(title) => read(title)}
      />
      {view.kind === 'reading' && (
        <p className="wiki-status" data-testid="wiki-reading" role="status">
          Reading {view.title}…{' '}
          <button type="button" className="btn btn-quiet" data-testid="wiki-cancel" onClick={() => {
            run.current++;
            setView({ kind: 'search' });
          }}>Cancel</button>
        </p>
      )}
      {view.kind === 'error' && (
        <p className="wiki-status field-error" data-testid="wiki-error" role="alert">
          {view.message}{' '}
          {view.retry && <button type="button" className="btn" data-testid="wiki-retry" onClick={view.retry}>Try again</button>}
        </p>
      )}
      {view.kind === 'disambig' && (
        <div className="wiki-status">
          <p>This is a list of articles; pick one of them</p>
          <ul className="wiki-hits">
            {view.links.map((l) => (
              <li key={l}>
                <button type="button" className="wiki-hit" data-testid={`wiki-disambig-${l}`} onClick={() => read(l)}>{l}</button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {view.kind === 'existing' && (
        <div className="wiki-status" role="alert">
          <p>{view.name} is already in your library.</p>
          <button type="button" className="btn" data-testid="wiki-existing-open" onClick={() => void navigate(`/card/${view.cardId}`)}>Open it</button>{' '}
          <button type="button" className="btn btn-primary" data-testid="wiki-existing-import" onClick={() => read(view.title, { cardId: view.cardId })}>Import into it</button>
        </div>
      )}
    </div>
  );
}
