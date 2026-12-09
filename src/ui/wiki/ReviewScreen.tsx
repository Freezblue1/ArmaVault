import type { ImportPlan } from '../../core/wiki/importer';

export function ReviewScreen(props: { plan: ImportPlan; onCancel: () => void; onDone: (cardId: string) => void }) {
  return <h1>Import from “{props.plan.article.title}”</h1>;
}
