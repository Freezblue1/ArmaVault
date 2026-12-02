import { DatabaseSync, backup as sqliteBackup } from 'node:sqlite';
import { QueuedDriver } from '../../core/db/queued-driver';
import type { ExecuteResult, SqlRow, SqlValue } from '../../core/db/driver';

/** SqlDriver over Node's built-in SQLite. Used by tests, scripts and a future sync server. */
export class NodeSqlDriver extends QueuedDriver {
  private constructor(private readonly db: DatabaseSync) {
    super();
  }

  static open(path: string): NodeSqlDriver {
    const db = new DatabaseSync(path);
    if (path !== ':memory:') db.exec('PRAGMA journal_mode = WAL');
    db.exec('PRAGMA foreign_keys = ON');
    return new NodeSqlDriver(db);
  }

  protected rawQuery(sql: string, params: SqlValue[]): Promise<SqlRow[]> {
    const rows = this.db.prepare(sql).all(...params) as SqlRow[];
    return Promise.resolve(rows.map((r) => ({ ...r })));
  }

  protected rawExecute(sql: string, params: SqlValue[]): Promise<ExecuteResult> {
    const r = this.db.prepare(sql).run(...params);
    return Promise.resolve({ changes: Number(r.changes), lastInsertRowid: Number(r.lastInsertRowid) });
  }

  protected rawExec(sql: string): Promise<void> {
    this.db.exec(sql);
    return Promise.resolve();
  }

  protected async rawBackup(destPath: string): Promise<void> {
    await sqliteBackup(this.db, destPath);
  }

  protected rawClose(): Promise<void> {
    this.db.close();
    return Promise.resolve();
  }
}
