import type { CardCategory, CardCover } from '../domain/types';

/** One filter. All conditions of a query AND together; values inside one condition OR together. */
export type Condition =
  | { kind: 'category'; anyOf: CardCategory[] }
  | { kind: 'type'; anyOf: string[] }
  | { kind: 'choice'; paths: string[]; anyOf: string[] }
  | { kind: 'ref'; paths: string[]; anyOf: string[] }
  | { kind: 'number'; paths: string[]; min?: number; max?: number }
  | { kind: 'date'; paths: string[]; from?: number; to?: number }
  | { kind: 'inService'; from: number; to: number; includePrototypes?: boolean }
  | { kind: 'row'; rows: string; where: Condition[] }
  | { kind: 'tag'; anyOf: string[] }
  | { kind: 'collection'; anyOf: string[] }
  | { kind: 'text'; query: string };

export type SortSpec = { path: string; dir: 'asc' | 'desc'; agg?: 'min' | 'max' };

export type LibraryQuery = {
  conditions: Condition[];
  sort: SortSpec;
  view?: 'grid' | 'table';
  columns?: string[];
};

export type LibraryItem = {
  id: string;
  typeKey: string;
  name: string;
  isSample: boolean;
  values: Record<string, number | string | null>;
  cover: CardCover | null;
};
