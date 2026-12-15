import type { PictureCandidate } from '../../core/wiki/importer';
import { useWikiThumb } from './useWikiImport';

/**
 * Commons' own small copy of a picture, at one of Wikimedia's standard widths (250 px):
 * …/commons/a/ab/F.jpg → …/commons/thumb/a/ab/F.jpg/250px-F.jpg; a scaled copy (…/thumb/a/ab/F.jpg/3840px-F.jpg) is resized.
 */
export function commonsThumb(url: string, width = 250): string | null {
  const m = /^(https:\/\/(?:upload|thumb)\.wikimedia\.org\/wikipedia\/commons)\/(?:thumb\/)?([0-9a-f]\/[0-9a-f]{2})\/([^/?#]+)/.exec(url);
  return m ? `${m[1]}/thumb/${m[2]}/${m[3]}/${width}px-${m[3]}` : null;
}

function Option(props: { p: PictureCandidate; i: number; ticked: boolean; onToggle: () => void }) {
  const src = useWikiThumb(commonsThumb(props.p.url));
  return (
    <label className="picture-option" title={props.p.caption || props.p.file}>
      {src ? <img className="wiki-thumb" src={src} alt="" /> : <span className="wiki-thumb" aria-hidden="true" />}
      <span>
        <input type="checkbox" data-testid={`review-picture-${props.i}`} checked={props.ticked} onChange={props.onToggle} />{' '}
        {props.p.license || 'Licence unknown'}
      </span>
    </label>
  );
}

/** Pictures from Commons, with their licence; ticked ones go into the gallery after Apply. */
export function PictureStrip(props: { pictures: PictureCandidate[]; ticked: Set<string>; onToggle: (file: string) => void }) {
  return (
    <section>
      <h2 className="review-section">Pictures</h2>
      <div className="picture-strip">
        {props.pictures.map((p, i) => (
          <Option key={p.file} p={p} i={i} ticked={props.ticked.has(p.file)} onToggle={() => props.onToggle(p.file)} />
        ))}
      </div>
    </section>
  );
}
