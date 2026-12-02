import type { SqlDriver } from '../db/driver';
import { defaultClock, defaultIdGen, type Clock, type IdGen } from '../ids';
import { CardRepo } from './card-repo';
import { CardTypeRepo } from './card-type-repo';
import { ChoiceRepo } from './choice-repo';
import { LibraryRepo } from './library-repo';

export { CardRepo, fieldPathLabel, type ListCardsOptions, type RefLink } from './card-repo';
export { CardTypeRepo } from './card-type-repo';
export { ChoiceRepo } from './choice-repo';
export { LibraryRepo, type IndexedPath, type QuickResult } from './library-repo';

export interface Repositories {
  cardTypes: CardTypeRepo;
  choices: ChoiceRepo;
  cards: CardRepo;
  library: LibraryRepo;
}

export function createRepositories(db: SqlDriver, opts: { ids?: IdGen; clock?: Clock } = {}): Repositories {
  const ids = opts.ids ?? defaultIdGen;
  const clock = opts.clock ?? defaultClock;
  const cardTypes = new CardTypeRepo(db);
  return {
    cardTypes,
    choices: new ChoiceRepo(db, ids, clock),
    cards: new CardRepo(db, cardTypes, ids, clock),
    library: new LibraryRepo(db, cardTypes),
  };
}
