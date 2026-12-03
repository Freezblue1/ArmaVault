export type RelationCategory = 'lineage' | 'rival' | 'shared' | 'together' | 'custom';
export type LineageDirection = 'from_is_child' | 'from_is_parent';

export type BuiltinRelationType = {
  key: string;
  label: string;
  /** Null for symmetric types (same wording both ways). */
  inverseLabel: string | null;
  category: RelationCategory;
  lineage: LineageDirection | null;
};

/** Built-in relation types (Phase 3 design §5.1). "Same gun/engine" are derived, not stored. */
export const BUILTIN_RELATION_TYPES: BuiltinRelationType[] = [
  { key: 'successor_of', label: 'Successor of', inverseLabel: 'Predecessor of', category: 'lineage', lineage: 'from_is_child' },
  { key: 'variant_of', label: 'Variant of', inverseLabel: 'Has variant', category: 'lineage', lineage: 'from_is_child' },
  { key: 'derived_from', label: 'Derived from', inverseLabel: 'Basis for', category: 'lineage', lineage: 'from_is_child' },
  { key: 'prototype_of', label: 'Prototype of', inverseLabel: 'Has prototype', category: 'lineage', lineage: 'from_is_parent' },
  { key: 'faced_in_combat', label: 'Faced in combat', inverseLabel: null, category: 'rival', lineage: null },
  { key: 'designed_to_counter', label: 'Designed to counter', inverseLabel: 'Countered by', category: 'rival', lineage: null },
  { key: 'shares_chassis_with', label: 'Shares chassis with', inverseLabel: null, category: 'shared', lineage: null },
  { key: 'escorted', label: 'Escorted', inverseLabel: 'Escorted by', category: 'together', lineage: null },
  { key: 'combined_arms_with', label: 'Combined arms with', inverseLabel: null, category: 'together', lineage: null },
];
