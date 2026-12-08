import type { Migration } from '../migrate';
import { m001Init } from './001_init';
import { m002Library } from './002_library';
import { m003Relations } from './003_relations';
import { m004Graph } from './004_graph';
import { m005Media } from './005_media';
import { m006ComparisonSettings } from './006_comparison_settings';
import { m007CustomTypes } from './007_custom_types';

export const MIGRATIONS: Migration[] = [m001Init, m002Library, m003Relations, m004Graph, m005Media, m006ComparisonSettings, m007CustomTypes];
