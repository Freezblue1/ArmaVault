import { BUILTIN_GROUPS, BUILTIN_TYPES } from '../../src/core/builtin';
import type { CardType } from '../../src/core/domain/types';

/** Assembles a CardType from built-in definitions without a database. */
export function builtinCardType(key: string): CardType {
  const t = BUILTIN_TYPES.find((x) => x.key === key);
  if (!t) throw new Error(`no built-in type ${key}`);
  return {
    id: `type-${key}`, key, name: t.name, namePlural: t.namePlural, icon: t.icon, category: t.category,
    isBuiltin: true, sortOrder: 0, tileFields: null,
    groups: t.groups.map((gk, gi) => {
      const g = BUILTIN_GROUPS.find((x) => x.key === gk)!;
      return {
        id: `group-${gk}`, key: gk, label: g.label, sortOrder: gi, copiedFrom: null, isBuiltin: true,
        fields: g.fields.map((f, fi) => ({ ...f, id: `field-${gk}-${f.key}`, sortOrder: fi, isBuiltin: true, hidden: false })),
      };
    }),
  };
}
