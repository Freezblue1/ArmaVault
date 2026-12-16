import type { SqlDriver } from '../db/driver';
import { defaultClock, defaultIdGen, type Clock, type IdGen } from '../ids';
import { CardRepo } from './card-repo';
import { CardTypeRepo } from './card-type-repo';
import { ChoiceRepo } from './choice-repo';
import { LibraryRepo } from './library-repo';
import { TagRepo } from './tag-repo';
import { CollectionRepo } from './collection-repo';
import { SmartCollectionRepo } from './smart-repo';
import { MaintenanceRepo } from './maintenance-repo';
import { RelationRepo } from './relation-repo';
import { GraphRepo } from './graph-repo';
import { TimelineRepo } from './timeline-repo';
import { SourceRepo } from './source-repo';
import { MediaRepo } from './media-repo';
import { SettingsRepo } from './settings-repo';
import { TypeEditRepo } from './type-edit-repo';
import { ComparisonRepo } from './comparison-repo';
import { NO_MEDIA, type MediaStore } from '../media/store';
import { NO_WEB, type WebFetcher } from '../web/fetcher';
import { WikiClient } from '../wiki/client';
import { WikiImporter } from '../wiki/importer';
import { TrashRepo } from '../trash/trash-repo';
import { ExclusiveLock } from '../library/lock';
import { BackupService } from '../library/backup';
import { LibraryOps } from '../library/restore';
import type { LibraryHost } from '../library/host';

export { CardRepo, fieldPathLabel, type ListCardsOptions, type RefLink } from './card-repo';
export { CardTypeRepo } from './card-type-repo';
export { ChoiceRepo, type ChoiceListSummary } from './choice-repo';
export { LibraryRepo, type IndexedPath, type QuickResult } from './library-repo';
export { TagRepo, TAG_COLORS, type Tag } from './tag-repo';
export { CollectionRepo, type Collection } from './collection-repo';
export { SmartCollectionRepo, type SmartCollection } from './smart-repo';
export { RelationRepo, type RelationType, type RelationView } from './relation-repo';
export { GraphRepo, DEFAULT_GRAPH_SHOW, GRAPH_DROP_LIMIT, type GraphShow, type GraphNode, type GraphEdge, type GraphLayout, type NodePlacement, type CardBrief } from './graph-repo';
export { MediaRepo, MediaError, type CardImage, type ImagePatch } from './media-repo';
export { NO_MEDIA, mediaRelPath, MEDIA_ERRORS, MAX_MEDIA_BYTES, type MediaStore, type MediaInfo, type MediaSize, type MediaExt } from '../media/store';
export type { AnnotationShape, LabelText, AnnotationColor, StrokeWidth, LabelSize, Point } from '../annotation/shapes';
export { SourceRepo, SOURCE_KINDS, type Source, type SourceInput, type SourceKind, type CitedBy } from './source-repo';
export { mergeKeepingCites, collectCitations, type CitePath, type CitationEntry } from '../citations/cites';
export { SettingsRepo, type ThemeChoice } from './settings-repo';
export { TypeEditRepo, COMMON_SECTIONS } from './type-edit-repo';
export { WikiImporter, type ImportPlan, type PlanRow, type Target, type PictureCandidate, type ChoiceInfo, type LinkInfo } from '../wiki/importer';
export { ComparisonRepo, MAX_COMPARED, type Comparison } from './comparison-repo';
export { BackupService, backupName, isAutoBackupName, planAutoBackup, localDay } from '../library/backup';
export { LibraryOps, type RestoreCheck } from '../library/restore';
export { isSyncedPath } from '../library/synced';
export type { LibraryHost, LibraryConfig, LibraryInfo, BackupManifest, BackupEvery, BackupProblem, PreviousFolder, Progress } from '../library/host';
export { TrashRepo, type TrashImpact, type TrashItem, type TrashKind, type TrashFilter, type TrashRef, type TrashGroup } from '../trash/trash-repo';
export { TimelineRepo, TIMELINE_LIMIT, NOT_SET_KEY, type TimelineBar, type TimelineBand, type TimelineGroup, type TimelineGroupBy, type TimelineData } from './timeline-repo';

export interface Repositories {
  cardTypes: CardTypeRepo;
  choices: ChoiceRepo;
  cards: CardRepo;
  library: LibraryRepo;
  tags: TagRepo;
  collections: CollectionRepo;
  smart: SmartCollectionRepo;
  maintenance: MaintenanceRepo;
  relations: RelationRepo;
  graph: GraphRepo;
  timeline: TimelineRepo;
  sources: SourceRepo;
  media: MediaRepo;
  settings: SettingsRepo;
  comparisons: ComparisonRepo;
  typeEdit: TypeEditRepo;
  wiki: WikiImporter;
  trash: TrashRepo;
  /** Held by backups; Delete forever, Empty Trash, Delete sample data and media cleanup wait for it. */
  maintenanceLock: ExclusiveLock;
  backup: BackupService;
  libraryOps: LibraryOps;
}

export function createRepositories(db: SqlDriver, opts: { ids?: IdGen; clock?: Clock; media?: MediaStore; web?: WebFetcher; host?: LibraryHost | null } = {}): Repositories {
  const ids = opts.ids ?? defaultIdGen;
  const clock = opts.clock ?? defaultClock;
  const maintenanceLock = new ExclusiveLock();
  const media = new MediaRepo(db, opts.media ?? NO_MEDIA, ids, clock, maintenanceLock);
  const covers = (cardIds: string[]) => media.covers(cardIds);
  const cardTypes = new CardTypeRepo(db);
  const library = new LibraryRepo(db, cardTypes, covers);
  const settings = new SettingsRepo(db, clock);
  const cards = new CardRepo(db, cardTypes, ids, clock, covers);
  const repos: Repositories = {
    cardTypes,
    choices: new ChoiceRepo(db, ids, clock, cardTypes),
    cards,
    library,
    tags: new TagRepo(db, ids, clock),
    collections: new CollectionRepo(db, ids, clock),
    smart: new SmartCollectionRepo(db, ids, clock),
    maintenance: new MaintenanceRepo(db, cardTypes, () => repos, maintenanceLock),
    relations: new RelationRepo(db, ids, clock),
    graph: new GraphRepo(db, ids, clock, covers),
    timeline: new TimelineRepo(db, library, clock),
    sources: new SourceRepo(db, cardTypes, ids, clock, cards),
    media,
    settings,
    comparisons: new ComparisonRepo(db, ids, clock),
    typeEdit: new TypeEditRepo(db, ids, clock, cardTypes),
    wiki: new WikiImporter(db, () => repos, new WikiClient(opts.web ?? NO_WEB), ids, clock),
    trash: new TrashRepo(db, cardTypes, opts.media ?? NO_MEDIA, clock, media, maintenanceLock),
    maintenanceLock,
    backup: new BackupService(db, opts.host ?? null, maintenanceLock, settings, clock),
    libraryOps: new LibraryOps(db, opts.host ?? null, maintenanceLock, clock),
  };
  return repos;
}
