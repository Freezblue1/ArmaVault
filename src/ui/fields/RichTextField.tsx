import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { EditorContent, useEditor, useEditorState, type Editor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import { Placeholder } from '@tiptap/extensions';
import { TableKit } from '@tiptap/extension-table';
import { pendingSaves } from '../pending-saves';
import { useRepos } from '../repo-context';
import { cardMention } from './mention';
import { CitationMark, citationNumbersKey } from './citation-mark';
import { textCiteKey } from '../../core/citations/cites';
import type { Citation, RichTextConfig } from '../../core/domain/types';
import { CitePopover, useCiteStart } from '../citations/citations';
import { citationText, sourceKeys } from '../citations/source-queries';
import { errorMessage, type FieldEditorProps } from './types';

function Toolbar(props: { editor: Editor; onCite: () => void }) {
  const { editor } = props;
  const state = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      h2: e.isActive('heading', { level: 2 }),
      h3: e.isActive('heading', { level: 3 }),
      bullet: e.isActive('bulletList'),
      ordered: e.isActive('orderedList'),
      link: e.isActive('link'),
      canCite: !e.state.selection.empty || e.isActive('citation'),
    }),
  });
  const [linking, setLinking] = useState(false);
  const [href, setHref] = useState('');
  const btn = (label: string, pressed: boolean, run: () => void) => (
    <button type="button" className="btn btn-quiet" aria-pressed={pressed} onMouseDown={(e) => e.preventDefault()} onClick={run}>
      {label}
    </button>
  );
  return (
    <div className="rich-toolbar" role="toolbar" aria-label="Formatting">
      {btn('Heading', state.h2, () => editor.chain().focus().toggleHeading({ level: 2 }).run())}
      {btn('Subheading', state.h3, () => editor.chain().focus().toggleHeading({ level: 3 }).run())}
      {btn('Bullets', state.bullet, () => editor.chain().focus().toggleBulletList().run())}
      {btn('Numbered', state.ordered, () => editor.chain().focus().toggleOrderedList().run())}
      {btn('Table', false, () => editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run())}
      {btn('Link', state.link, () => {
        setHref(String(editor.getAttributes('link').href ?? ''));
        setLinking((l) => !l);
      })}
      {linking && (
        <input
          className="input"
          style={{ maxWidth: '18rem' }}
          autoFocus
          aria-label="Link address"
          placeholder="https://… (empty removes the link)"
          value={href}
          onChange={(e) => setHref(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              const chain = editor.chain().focus().extendMarkRange('link');
              if (href.trim()) chain.setLink({ href: href.trim() }).run();
              else chain.unsetLink().run();
              setLinking(false);
            } else if (e.key === 'Escape') {
              setLinking(false);
            }
          }}
        />
      )}
      <button type="button" className="btn btn-quiet" data-testid="rich-cite" disabled={!state.canCite}
        title={state.canCite ? 'Cite a source for the selected text' : 'Select text to cite a source for it'}
        onMouseDown={(e) => e.preventDefault()} onClick={props.onCite}>
        Cite
      </button>
      <span className="unit" style={{ marginLeft: 'auto', alignSelf: 'center' }}>Type @ to link a card</span>
    </div>
  );
}

/** Rich text (headings, lists, tables, links, @ mentions). Saves 600 ms after typing stops and on blur. */
export function RichTextField(p: FieldEditorProps) {
  const repos = useRepos();
  const [error, setError] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onChangeRef = useRef(p.onChange);
  onChangeRef.current = p.onChange;
  const navigate = useNavigate();
  const [citing, setCiting] = useState<{ from: number; to: number; existing: Citation | null } | null>(null);
  // Marker numbers and hover text come from outside the editor; refs keep the extension stable.
  const start = useCiteStart(textCiteKey(p.def.key));
  const sources = useQuery({ queryKey: [...sourceKeys.all, 'list', ''], queryFn: () => repos.sources.list() }).data;
  const live = useRef({ start, sources, navigate });
  live.current = { start, sources, navigate };
  const guide = (p.def.config as RichTextConfig).placeholder ?? '';
  const extensions = useMemo(
    () => [
      StarterKit.configure({ heading: { levels: [2, 3, 4] }, link: { openOnClick: false } }),
      TableKit.configure({ table: { resizable: false } }),
      Placeholder.configure({ placeholder: guide }),
      cardMention(repos),
      CitationMark.configure({
        start: () => live.current.start,
        describe: (c) => {
          const list = live.current.sources;
          return citationText(list ? (list.find((s) => s.id === c.sourceId) ?? null) : undefined, c);
        },
        open: (id) => void live.current.navigate(`/sources/${id}`),
      }),
    ],
    [repos, guide],
  );

  const saveNow = (editor: Editor) => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    const promise = onChangeRef.current({ v: editor.getJSON() }).then(
      () => setError(null),
      (err: unknown) => setError(errorMessage(err)),
    );
    return pendingSaves.track(promise);
  };

  const editor = useEditor({
    extensions,
    content: (p.value?.v as object | undefined) ?? '',
    editorProps: {
      attributes: { role: 'textbox', 'aria-multiline': 'true', 'aria-label': p.def.label, class: 'rich-prose' },
    },
    onUpdate: ({ editor: e }) => {
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => void saveNow(e), 600);
    },
    onBlur: ({ editor: e }) => {
      if (timer.current) void saveNow(e);
    },
  });

  useEffect(() => {
    if (!editor) return;
    const off = pendingSaves.onFlush(() => {
      if (timer.current) void saveNow(editor);
    });
    return () => {
      off();
      if (timer.current) void saveNow(editor);
    };
    // saveNow only reads refs, so registering once per editor is enough.
  }, [editor]);

  // Redraw the markers when their numbering or the source names change.
  useEffect(() => {
    if (editor && !editor.isDestroyed) editor.view.dispatch(editor.state.tr.setMeta(citationNumbersKey, true));
  }, [editor, start, sources]);

  if (!editor) return null;

  const startCite = () => {
    if (editor.state.selection.empty && editor.isActive('citation')) editor.commands.extendMarkRange('citation');
    const { from, to } = editor.state.selection;
    const a = editor.isActive('citation') ? (editor.getAttributes('citation') as Record<string, unknown>) : null;
    const existing: Citation | null = a && typeof a.sourceId === 'string'
      ? {
        sourceId: a.sourceId,
        ...(typeof a.page === 'string' ? { page: a.page } : {}),
        ...(typeof a.timestamp === 'string' ? { timestamp: a.timestamp } : {}),
        ...(typeof a.note === 'string' ? { note: a.note } : {}),
      }
      : null;
    setCiting({ from, to, existing });
  };

  return (
    <div className="rich">
      <div className="popover-anchor">
        <Toolbar editor={editor} onCite={startCite} />
        {citing && (
          <CitePopover title="selected text" single cites={citing.existing ? [citing.existing] : []} onClose={() => setCiting(null)}
            onSave={(cites) => {
              const chain = editor.chain().focus().setTextSelection({ from: citing.from, to: citing.to });
              if (cites[0]) chain.setMark('citation', { page: null, timestamp: null, note: null, ...cites[0] }).run();
              else chain.unsetMark('citation').run();
              return Promise.resolve();
            }} />
        )}
      </div>
      <EditorContent editor={editor} className="rich-content" />
      {error && <p className="field-error" role="alert" data-testid={`field-error-${p.idBase}`}>{error}</p>}
    </div>
  );
}
