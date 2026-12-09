import { useState, type FormEvent } from 'react';
import type { SearchHit } from '../../core/wiki/client';
import { useWikiThumb } from './useWikiImport';

function Thumb(props: { url: string | null }) {
  const src = useWikiThumb(props.url);
  return src ? <img className="wiki-thumb" src={src} alt="" /> : <span className="wiki-thumb" aria-hidden="true" />;
}

/** Search box, results with short descriptions and thumbnails, and "Or paste a link" (design §6). */
export function ArticleSearch(props: {
  query: string;
  onQuery: (q: string) => void;
  hits: SearchHit[] | null;
  busy: boolean;
  onSearch: () => void;
  onPick: (titleOrUrl: string) => void;
}) {
  const [link, setLink] = useState('');
  const submit = (e: FormEvent) => {
    e.preventDefault();
    props.onSearch();
  };
  const paste = (e: FormEvent) => {
    e.preventDefault();
    if (link.trim()) props.onPick(link.trim());
  };
  return (
    <div className="wiki-search">
      <form className="wiki-search-row" onSubmit={submit}>
        <input className="input" data-testid="wiki-search-input" aria-label="Search Wikipedia" autoFocus
          value={props.query} onChange={(e) => props.onQuery(e.target.value)} />
        <button type="submit" className="btn btn-primary" data-testid="wiki-search-submit" disabled={props.busy || !props.query.trim()}>Search</button>
      </form>
      {props.hits && (
        props.hits.length ? (
          <ul className="wiki-hits">
            {props.hits.map((h) => (
              <li key={h.title}>
                <button type="button" className="wiki-hit" data-testid={`wiki-hit-${h.title}`} disabled={props.busy} onClick={() => props.onPick(h.title)}>
                  <Thumb url={h.thumb} />
                  <span className="wiki-hit-title">{h.title}</span>
                  {h.description && <span className="wiki-hit-desc"> — {h.description}</span>}
                </button>
              </li>
            ))}
          </ul>
        ) : <p className="hint">No articles found.</p>
      )}
      <form className="wiki-search-row" onSubmit={paste}>
        <label className="hint" htmlFor="wiki-link">Or paste a link:</label>
        <input id="wiki-link" className="input" data-testid="wiki-link-input" placeholder="https://en.wikipedia.org/wiki/…"
          value={link} onChange={(e) => setLink(e.target.value)} />
      </form>
    </div>
  );
}
