/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * A Cloudflare D1 binding backed by a real in-memory SQLite (sql.js, WASM),
 * so D1Storage's SQL is executed for real instead of being string-matched.
 * Implements the subset D1Storage uses: prepare().bind().first()/all()/run()
 * and batch().
 */
import initSqlJs, { Database } from 'sql.js';

class Statement {
  constructor(
    private db: Database,
    readonly sql: string,
    private params: unknown[] = []
  ) {}

  bind(...params: unknown[]) {
    return new Statement(this.db, this.sql, params);
  }

  rows(): Record<string, any>[] {
    const stmt = this.db.prepare(this.sql);
    stmt.bind(this.params as any);
    const out: Record<string, any>[] = [];
    while (stmt.step()) out.push(stmt.getAsObject());
    stmt.free();
    return out;
  }

  async first() {
    return this.rows()[0] ?? null;
  }
  async all() {
    return { results: this.rows(), success: true };
  }
  async run() {
    this.db.run(this.sql, this.params as any);
    // like D1: meta.changes = rows written by this statement
    return { success: true, meta: { changes: this.db.getRowsModified() } };
  }
}

export interface SqliteD1 {
  prepare(sql: string): Statement;
  batch(stmts: Statement[]): Promise<unknown[]>;
  /** Test-only: run raw SQL and return rows. */
  query(sql: string, params?: unknown[]): Record<string, any>[];
  /** Test-only: SQL statements executed via prepare(). */
  log: string[];
}

export async function createSqliteD1(): Promise<SqliteD1> {
  const SQL = await initSqlJs();
  const db = new SQL.Database();
  const log: string[] = [];
  return {
    log,
    prepare(sql: string) {
      log.push(sql.replace(/\s+/g, ' ').trim());
      return new Statement(db, sql);
    },
    async batch(stmts: Statement[]) {
      db.run('BEGIN');
      try {
        const out = [];
        for (const s of stmts) out.push(await s.run());
        db.run('COMMIT');
        return out;
      } catch (e) {
        db.run('ROLLBACK');
        throw e;
      }
    },
    query(sql: string, params: unknown[] = []) {
      return new Statement(db, sql, params).rows();
    },
  };
}
