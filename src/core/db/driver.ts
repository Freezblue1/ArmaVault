export type SqlValue = string | number | null | Uint8Array;
export type SqlRow = Record<string, SqlValue>;

export interface ExecuteResult {
  changes: number;
  lastInsertRowid: number;
}

/**
 * The only way core code talks to SQLite. Implemented by the Tauri bridge in the app
 * and by node:sqlite in tests and scripts.
 */
export interface SqlDriver {
  query<T extends SqlRow = SqlRow>(sql: string, params?: SqlValue[]): Promise<T[]>;
  execute(sql: string, params?: SqlValue[]): Promise<ExecuteResult>;
  /** Runs one or more statements without parameters. */
  exec(sql: string): Promise<void>;
  /**
   * Runs `fn` inside a transaction. Transactions are serialized; operations on the root
   * driver wait while one is open. Use the `tx` handle inside `fn`; calling
   * `tx.transaction` joins the open transaction instead of starting a new one.
   */
  transaction<T>(fn: (tx: SqlDriver) => Promise<T>): Promise<T>;
  backup(destPath: string): Promise<void>;
  close(): Promise<void>;
}
