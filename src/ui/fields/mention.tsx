import { useEffect, useImperativeHandle, useState, type Ref } from 'react';
import Mention from '@tiptap/extension-mention';
import { NodeViewWrapper, ReactNodeViewRenderer, ReactRenderer, type ReactNodeViewProps } from '@tiptap/react';
import type { SuggestionKeyDownProps, SuggestionProps } from '@tiptap/suggestion';
import type { CardSummary } from '../../core/domain/types';
import type { Repositories } from '../../core/repo';
import { CardRefLink } from './ReferenceField';

function MentionView(props: ReactNodeViewProps) {
  const id = String(props.node.attrs.id ?? '');
  return (
    <NodeViewWrapper as="span" className="mention-wrap" contentEditable={false}>
      <CardRefLink id={id} />
    </NodeViewWrapper>
  );
}

type ListHandle = { onKeyDown: (e: KeyboardEvent) => boolean };

function MentionList(props: SuggestionProps<CardSummary> & { ref?: Ref<ListHandle> }) {
  const [active, setActive] = useState(0);
  useEffect(() => setActive(0), [props.items]);
  const pick = (i: number) => {
    const item = props.items[i];
    if (item) props.command({ id: item.id, label: item.name });
  };
  useImperativeHandle(props.ref, () => ({
    onKeyDown: (e: KeyboardEvent) => {
      if (e.key === 'ArrowDown') {
        setActive((a) => Math.min(a + 1, props.items.length - 1));
        return true;
      }
      if (e.key === 'ArrowUp') {
        setActive((a) => Math.max(a - 1, 0));
        return true;
      }
      if (e.key === 'Enter') {
        pick(active);
        return true;
      }
      return false;
    },
  }));
  if (props.items.length === 0) {
    return <div className="combo-list mention-list"><div className="combo-option">No card matches “{props.query}”</div></div>;
  }
  return (
    <ul className="combo-list mention-list" role="listbox" aria-label="Mention a card">
      {props.items.map((c, i) => (
        <li key={c.id} role="option" aria-selected={i === active} className="combo-option"
          onMouseDown={(e) => e.preventDefault()} onMouseEnter={() => setActive(i)} onClick={() => pick(i)}>
          {c.name}
        </li>
      ))}
    </ul>
  );
}

/** "@" mentions of other cards, shown as live links with the card's current name. */
export function cardMention(repos: Repositories) {
  return Mention.extend({
    addNodeView() {
      return ReactNodeViewRenderer(MentionView);
    },
  }).configure({
    renderText: ({ node }) => `@${String(node.attrs.label ?? '')}`,
    suggestion: {
      char: '@',
      items: ({ query }) => repos.cards.list({ nameQuery: query, limit: 8 }),
      render: () => {
        let renderer: ReactRenderer<ListHandle, SuggestionProps<CardSummary>> | null = null;
        const place = (props: SuggestionProps<CardSummary>) => {
          const rect = props.clientRect?.();
          const el = renderer?.element;
          if (!rect || !el) return;
          Object.assign(el.style, { position: 'fixed', left: `${rect.left}px`, top: `${rect.bottom + 4}px`, width: '18rem', zIndex: '40' });
        };
        return {
          onStart: (props: SuggestionProps<CardSummary>) => {
            renderer = new ReactRenderer(MentionList, { props, editor: props.editor });
            document.body.appendChild(renderer.element);
            place(props);
          },
          onUpdate: (props: SuggestionProps<CardSummary>) => {
            renderer?.updateProps(props);
            place(props);
          },
          onKeyDown: (props: SuggestionKeyDownProps) => {
            if (props.event.key === 'Escape') {
              renderer?.destroy();
              renderer?.element.remove();
              renderer = null;
              return true;
            }
            return renderer?.ref?.onKeyDown(props.event) ?? false;
          },
          onExit: () => {
            renderer?.destroy();
            renderer?.element.remove();
            renderer = null;
          },
        };
      },
    },
  });
}
