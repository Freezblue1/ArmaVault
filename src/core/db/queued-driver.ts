import type { ExecuteResult, SqlDriver, SqlRow, SqlValue } from './driver';

/**
 * Base for drivers over a single connection: serializes every operation and gives
 * transactions exclusive use of the connection through a `tx` handle.
 */
export abstract class QueuedDriver implements SqlDriver {
  private tail: Promise<unknown> = Promise.resolve();

  protected abstract rawQuery(sql: string, params: SqlValue[]): Promise<SqlRow[]>;
  protected abstract rawExecute(sql: string, params: SqlValue[]): Promise<ExecuteResult>;
  protected abstract rawExec(sql: string): Promise<void>;
  protected abstract rawBackup(destPath: string): Promise<void>;
  protected abstract rawClose(): Promise<void>;

  private enqueue<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.tail.then(fn, fn);
    this.tail = run.catch(() => undefined);
    return run;
  }

  query<T extends SqlRow = SqlRow>(sql: string, params: SqlValue[] = []): Promise<T[]> {
    return this.enqueue(() => this.rawQuery(sql, params) as Promise<T[]>);
  }

  execute(sql: string, params: SqlValue[] = []): Promise<ExecuteResult> {
    return this.enqueue(() => this.rawExecute(sql, params));
  }

  exec(sql: string): Promise<void> {
    return this.enqueue(() => this.rawExec(sql));
  }

  backup(destPath: string): Promise<void> {
    return this.enqueue(() => this.rawBackup(destPath));
  }

  close(): Promise<void> {
    return this.enqueue(() => this.rawClose());
  }

  transaction<T>(fn: (tx: SqlDriver) => Promise<T>): Promise<T> {
    return this.enqueue(async () => {
      await this.rawExec('BEGIN IMMEDIATE');
      try {
        const result = await fn(this.txHandle());
        await this.rawExec('COMMIT');
        return result;
      } catch (err) {
        await this.rawExec('ROLLBACK');
        throw err;
      }
    });
  }

  private txHandle(): SqlDriver {
    const tx: SqlDriver = {
      query: <T extends SqlRow = SqlRow>(sql: string, params: SqlValue[] = []) =>
        this.rawQuery(sql, params) as Promise<T[]>,
      execute: (sql, params = []) => this.rawExecute(sql, params),
      exec: (sql) => this.rawExec(sql),
      transaction: (fn) => fn(tx),
      backup: () => Promise.reject(new Error('backup is not allowed inside a transaction')),
      close: () => Promise.reject(new Error('close is not allowed inside a transaction')),
    };
    return tx;
  }
}
