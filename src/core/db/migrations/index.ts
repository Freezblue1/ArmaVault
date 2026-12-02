import type { Migration } from '../migrate';
import { m001Init } from './001_init';
import { m002Library } from './002_library';

export const MIGRATIONS: Migration[] = [m001Init, m002Library];
