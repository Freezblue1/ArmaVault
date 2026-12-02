import type { FieldEditorProps } from './types';

/** Placeholder until the rich text editor lands (Task 12). */
export function RichTextField(p: FieldEditorProps) {
  return <span className="field-display empty">{p.value ? 'Text' : 'Empty'}</span>;
}
