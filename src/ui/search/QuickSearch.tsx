import { useEffect, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { TypeIcon } from '../icons';
import { useCardTypes } from '../queries';
import { useRepos } from '../repo-context';
import { DEFAULT_QUERY, encodeQuery } from '../library/useLibraryQuery';

/** Renders "[match]" markers from search snippets as <mark>; all other text stays plain text. */
export function highlight(snippet: string): ReactNode[] {
  return snippet.split(/(\[[^\]]*\])/g).filter(Boolean).map((part, i) =>
    part.startsWith('[') && part.endsWith(']') ? <mark key={i}>{part.slice(1, -1)}</mark> : <span key={i}>{part}</span>);
}

function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

/** Ctrl+K search over names, designations, notes, history and track record. */
export function QuickSearch() {
  const repos = useRepos();
  const navigate = useNavigate();
  const types = useCardTypes().data ?? [];
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [active, setActive] = useState(0);
  const q = useDebounced(text.trim(), 120);
  const results = useQuery({
    queryKey: ['cards', 'quick', q],
    queryFn: () => repos.library.quickSearch(q, 8),
    enabled: open && q.length > 0,
  }).data ?? [];

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setOpen(true);
      }
    };
    const onOpen = () => setOpen(true);
    window.addEventListener('keydown', onKey);
    window.addEventListener('armory:open-search', onOpen);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('armory:open-search', onOpen);
    };
  }, []);
  useEffect(() => setActive(0), [q]);

  if (!open) return null;
  const close = () => {
    setOpen(false);
    setText('');
  };
  const openCard = (r: { kind: 'card' | 'source'; id: string }) => {
    close();
    void navigate(r.kind === 'source' ? `/sources/${r.id}` : `/card/${r.id}`);
  };
  const showAll = () => {
    const query = text.trim();
    close();
    void navigate(`/?q=${encodeQuery({ ...DEFAULT_QUERY, conditions: [{ kind: 'text', query }] })}`);
  };
  const count = results.length + (text.trim() ? 1 : 0);

  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className="dialog quick-search" data-testid="quick-search" role="dialog" aria-label="Search cards">
        <input
          className="input quick-input"
          data-testid="quick-search-input"
          autoFocus
          role="combobox"
          aria-expanded={count > 0}
          aria-controls="quick-results"
          aria-label="Search names, notes, history and battles"
          placeholder="Search names, notes, history and battles"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.preventDefault();
              close();
            } else if (e.key === 'ArrowDown') {
              e.preventDefault();
              setActive((a) => Math.min(a + 1, count - 1));
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              setActive((a) => Math.max(a - 1, 0));
            } else if (e.key === 'Enter') {
              e.preventDefault();
              const r = results[active];
              if (r) openCard(r);
              else if (text.trim()) showAll();
            }
          }}
        />
        <ul id="quick-results" className="quick-results" role="listbox">
          {results.map((r, i) => (
            <li key={r.id} role="option" aria-selected={i === active} data-testid={`quick-result-${r.id}`}
              className="quick-result" onMouseEnter={() => setActive(i)} onMouseDown={(e) => e.preventDefault()} onClick={() => openCard(r)}>
              <span className="quick-head">
                {r.kind === 'card' && <TypeIcon icon={types.find((t) => t.key === r.typeKey)?.icon ?? ''} />}
                <span className="quick-name">{r.name}</span>
                {r.kind === 'source' && <span className="unit">Source</span>}
              </span>
              {r.snippet !== r.name && <span className="quick-snippet">{highlight(r.snippet)}</span>}
            </li>
          ))}
          {text.trim() && (
            <li role="option" aria-selected={active === results.length} data-testid="quick-show-all" className="quick-result quick-all"
              onMouseEnter={() => setActive(results.length)} onMouseDown={(e) => e.preventDefault()} onClick={showAll}>
              Show all results in the library
            </li>
          )}
          {q && results.length === 0 && <li className="quick-empty">No card mentions “{q}”.</li>}
        </ul>
      </div>
    </div>
  );
}

/** Button that opens the quick search (also reachable with Ctrl+K). */
export function OpenSearchButton() {
  return (
    <button type="button" className="btn search-button" data-testid="open-search"
      onClick={() => window.dispatchEvent(new Event('armory:open-search'))}>
      Search <kbd>Ctrl K</kbd>
    </button>
  );
}
