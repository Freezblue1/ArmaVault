import type { TextConfig } from '../../core/domain/types';
import { ChoiceField } from './ChoiceField';
import { ComputedField } from './ComputedField';
import { MultiTextField } from './MultiTextField';
import { ReferenceField } from './ReferenceField';
import { RichTextField } from './RichTextField';
import { RowsField } from './RowsField';
import { DateField, NumberField, RangeField, TextField } from './ScalarFields';
import type { FieldEditorProps } from './types';

export type { FieldEditorProps } from './types';

export function FieldEditor(props: FieldEditorProps) {
  switch (props.def.kind) {
    case 'text':
      return (props.def.config as TextConfig).multi ? <MultiTextField {...props} /> : <TextField {...props} />;
    case 'number':
      return <NumberField {...props} />;
    case 'range':
      return <RangeField {...props} />;
    case 'date':
      return <DateField {...props} />;
    case 'choice':
      return <ChoiceField {...props} />;
    case 'reference':
      return <ReferenceField {...props} />;
    case 'computed':
      return <ComputedField def={props.def} data={props.card.data} {...(props.row ? { row: props.row } : {})} unitSystem={props.unitSystem} />;
    case 'rows':
      return <RowsField {...props} />;
    case 'rich_text':
      return <RichTextField {...props} />;
  }
}
