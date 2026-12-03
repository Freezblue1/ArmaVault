import { Mark, mergeAttributes } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import type { Node as PmNode } from '@tiptap/pm/model';
import { sameCitation } from '../../core/citations/cites';
import type { Citation } from '../../core/domain/types';

export type CitationMarkOptions = {
  /** Number of the field's first text citation on the card (reading order). */
  start: () => number;
  /** Hover text for a marker. */
  describe: (c: Citation) => string;
  /** Opens a citation's source. */
  open: (sourceId: string) => void;
};

export const citationNumbersKey = new PluginKey('citationNumbers');

const citationOf = (node: PmNode | null | undefined): Citation | null => {
  if (!node?.isText) return null;
  const m = node.marks.find((x) => x.type.name === 'citation');
  if (!m || typeof m.attrs.sourceId !== 'string' || !m.attrs.sourceId) return null;
  const a = m.attrs as Record<string, unknown>;
  const c: Citation = { sourceId: a.sourceId as string };
  if (typeof a.page === 'string' && a.page) c.page = a.page;
  if (typeof a.timestamp === 'string' && a.timestamp) c.timestamp = a.timestamp;
  if (typeof a.note === 'string' && a.note) c.note = a.note;
  return c;
};

/** A superscript number after each cited passage (neighbouring text with the same citation is one). */
function markers(doc: PmNode, opts: CitationMarkOptions): DecorationSet {
  const decos: Decoration[] = [];
  let n = opts.start();
  doc.descendants((node, pos, parent, index) => {
    const c = citationOf(node);
    if (!c || !parent) return;
    if (sameCitation(citationOf(parent.maybeChild(index + 1)), c)) return;
    const num = n++;
    decos.push(Decoration.widget(pos + node.nodeSize, () => {
      const sup = document.createElement('sup');
      sup.className = 'cite-marker';
      sup.dataset.testid = 'cite-marker';
      sup.title = opts.describe(c);
      sup.textContent = String(num);
      sup.contentEditable = 'false';
      sup.addEventListener('mousedown', (e) => e.preventDefault());
      sup.addEventListener('click', () => opts.open(c.sourceId));
      return sup;
    }, { side: 1, key: `${num}:${JSON.stringify(c)}:${opts.describe(c)}`, ignoreSelection: true }));
  });
  return DecorationSet.create(doc, decos);
}

/** Rich-text citation: `{ sourceId, page?, timestamp?, note? }` on a passage (Phase 5 design §8). */
export const CitationMark = Mark.create<CitationMarkOptions>({
  name: 'citation',
  inclusive: false,
  addOptions() {
    return { start: () => 1, describe: () => '', open: () => undefined };
  },
  addAttributes() {
    const attr = (key: string, html: string) => ({
      default: null,
      parseHTML: (el: HTMLElement) => el.getAttribute(`data-${html}`),
      renderHTML: (attrs: Record<string, unknown>) => (typeof attrs[key] === 'string' && attrs[key] ? { [`data-${html}`]: attrs[key] } : {}),
    });
    return {
      sourceId: attr('sourceId', 'source-id'), page: attr('page', 'page'), timestamp: attr('timestamp', 'timestamp'), note: attr('note', 'note'),
    };
  },
  parseHTML() {
    return [{ tag: 'span[data-citation]' }];
  },
  renderHTML({ HTMLAttributes }) {
    return ['span', mergeAttributes({ 'data-citation': '', class: 'cite-mark' }, HTMLAttributes), 0];
  },
  addProseMirrorPlugins() {
    const opts = this.options;
    return [new Plugin({ key: citationNumbersKey, props: { decorations: (state) => markers(state.doc, opts) } })];
  },
});
