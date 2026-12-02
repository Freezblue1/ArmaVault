import { invoke } from '@tauri-apps/api/core';
import { QueuedDriver } from '../../core/db/queued-driver';
import type { ExecuteResult, SqlRow, SqlValue } from '../../core/db/driver';

function toWire(params: SqlValue[]): unknown[] {
  return params.map((p) => (p instanceof Uint8Array ? Array.from(p) : p));
}

/** SqlDriver over the Rust SQLite bridge (src-tauri/src/db.rs). */
export class TauriSqlDriver extends QueuedDriver {
  static async open(path: string): Promise<TauriSqlDriver> {
    await invoke('db_open', { path });
    return new TauriSqlDriver();
  }

  protected rawQuery(sql: string, params: SqlValue[]): Promise<SqlRow[]> {
    return invoke<SqlRow[]>('db_query', { sql, params: toWire(params) });
  }

  protected rawExecute(sql: string, params: SqlValue[]): Promise<ExecuteResult> {
    return invoke<ExecuteResult>('db_execute', { sql, params: toWire(params) });
  }

  protected rawExec(sql: string): Promise<void> {
    return invoke('db_exec', { sql });
  }

  protected rawBackup(destPath: string): Promise<void> {
    return invoke('db_backup', { dest: destPath });
  }

  protected rawClose(): Promise<void> {
    return invoke('db_close');
  }
}
