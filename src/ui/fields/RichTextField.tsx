import { useEffect, useMemo, useRef, useState } from 'react';
import { EditorContent, useEditor, useEditorState, type Editor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import { TableKit } from '@tiptap/extension-table';
import { pendingSaves } from '../pending-saves';
import { useRepos } from '../repo-context';
import { cardMention } from './mention';
import { errorMessage, type FieldEditorProps } from './types';

function Toolbar(props: { editor: Editor }) {
  const { editor } = props;
  const state = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      h2: e.isActive('heading', { level: 2 }),
      h3: e.isActive('heading', { level: 3 }),
      bullet: e.isActive('bulletList'),
      ordered: e.isActive('orderedList'),
      link: e.isActive('link'),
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
  const extensions = useMemo(
    () => [
      StarterKit.configure({ heading: { levels: [2, 3, 4] }, link: { openOnClick: false } }),
      TableKit.configure({ table: { resizable: false } }),
      cardMention(repos),
    ],
    [repos],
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

  if (!editor) return null;
  return (
    <div className="rich">
      <Toolbar editor={editor} />
      <EditorContent editor={editor} className="rich-content" />
      {error && <p className="field-error" role="alert" data-testid={`field-error-${p.idBase}`}>{error}</p>}
    </div>
  );
}
