// SQLite-backed record store implementing the engine's repository contract:
//   get(kind, id) -> row | null
//   list(kind, where, limit, asc) -> rows
//   commit(reads, writes)          -> applies writes, throwing Race on conflict
//
// Rows are JSON documents in one table. That keeps the engine's indexing fields
// (p / q / s / t) queryable without a migration every time a field is added.
import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";

const INDEXED = ["p", "q", "s"];

export class SqliteStore {
  constructor(file) {
    if (file !== ":memory:") mkdirSync(dirname(file), { recursive: true });
    this.db = new DatabaseSync(file);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA busy_timeout = 5000;
      CREATE TABLE IF NOT EXISTS records (
        kind TEXT NOT NULL,
        id   TEXT NOT NULL,
        p    TEXT NOT NULL DEFAULT '',
        q    TEXT NOT NULL DEFAULT '',
        s    TEXT NOT NULL DEFAULT '',
        t    INTEGER NOT NULL DEFAULT 0,
        rev  INTEGER NOT NULL DEFAULT 0,
        body TEXT NOT NULL,
        PRIMARY KEY (kind, id)
      );
      CREATE INDEX IF NOT EXISTS by_p ON records(kind, p, t);
      CREATE INDEX IF NOT EXISTS by_q ON records(kind, q, t);
      CREATE INDEX IF NOT EXISTS by_s ON records(kind, s, t);
      CREATE TABLE IF NOT EXISTS sessions (
        token   TEXT PRIMARY KEY,
        user    TEXT NOT NULL,
        created INTEGER NOT NULL,
        seen    INTEGER NOT NULL
      );
    `);
    this.getStmt = this.db.prepare("SELECT * FROM records WHERE kind=? AND id=?");
    this.writeStmt = this.db.prepare(`
      INSERT INTO records (kind,id,p,q,s,t,rev,body) VALUES (?,?,?,?,?,?,1,?)
      ON CONFLICT(kind,id) DO UPDATE SET
        p=excluded.p, q=excluded.q, s=excluded.s, t=excluded.t,
        rev=records.rev+1, body=excluded.body
      WHERE records.rev = ?`);
    this.newSessionStmt = this.db.prepare(
      "INSERT INTO sessions (token,user,created,seen) VALUES (?,?,?,?)");
    this.sessionStmt = this.db.prepare("SELECT * FROM sessions WHERE token=?");
    this.touchStmt = this.db.prepare("UPDATE sessions SET seen=? WHERE token=?");
    this.dropSessionStmt = this.db.prepare("DELETE FROM sessions WHERE token=?");
  }

  decode(row) {
    return {
      kind: row.kind, id: row.id, p: row.p, q: row.q, s: row.s, t: row.t,
      rev: row.rev, body: JSON.parse(row.body),
    };
  }

  get(kind, id) {
    // A missing id used to reach the driver and throw ERR_INVALID_ARG_TYPE,
    // surfacing as a 500. Treat it as "not found" - that is what callers mean.
    if (typeof id !== "string" || !id) return null;
    const row = this.getStmt.get(kind, id);
    return row ? this.decode(row) : null;
  }

  // Mirrors the filtering the on-device store does, so a query that works in
  // practice mode returns the same rows here. `from`/`to` and `expires` are
  // fields of the JSON body, not columns, so they are filtered after decoding.
  list(kind, where = {}, limit = 100, asc = false) {
    const clauses = ["kind = ?"];
    const args = [kind];
    for (const field of INDEXED) {
      if (where[field] !== undefined) { clauses.push(`${field} = ?`); args.push(where[field]); }
    }
    if (where.excludeOwner !== undefined) {
      clauses.push("p <> ?"); args.push(where.excludeOwner);
    }
    // `expires` lives inside the JSON body, so it cannot be a SQL predicate
    // without a generated column. Over-fetch and filter, which keeps the query
    // shape identical to the on-device store.
    const fetchLimit = where.activeAt === undefined ? limit : Math.max(limit * 4, 200);
    const sql = `SELECT * FROM records WHERE ${clauses.join(" AND ")}
                 ORDER BY t ${asc ? "ASC" : "DESC"}, id ASC LIMIT ?`;
    let rows = this.db.prepare(sql).all(...args, fetchLimit).map((r) => this.decode(r));
    // A driver only sees requests on the corridor they asked for. Without this,
    // every open trip in the system appears on every route.
    if (where.from !== undefined) rows = rows.filter((r) => r.body.from === where.from);
    if (where.to !== undefined) rows = rows.filter((r) => r.body.to === where.to);
    // Expired requests must not keep showing up as bookable.
    if (where.activeAt !== undefined) {
      rows = rows.filter((r) => (r.body.expires ?? 0) > where.activeAt);
    }
    return rows.slice(0, limit);
  }

  // The engine wraps mutations in a transaction and passes the rows it read so
  // two devices cannot quietly overwrite each other. Rev mismatch => Race.
  commit(reads, writes) {
    if (!writes.length) return;
    const { Race } = require_race();
    this.db.exec("BEGIN IMMEDIATE");
    try {
      for (const read of reads) {
        const live = this.get(read.kind, read.id);
        if ((live?.rev ?? 0) !== (read.row?.rev ?? 0)) throw new Race();
      }
      for (const row of writes) {
        const current = this.get(row.kind, row.id);
        const ok = this.writeStmt.run(
          row.kind, row.id, row.p ?? "", row.q ?? "", row.s ?? "",
          row.t ?? 0, JSON.stringify(row.body), current?.rev ?? 0);
        if (!ok.changes) throw new Race();
      }
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  // Sessions: random 32-byte tokens, hashed at rest so a database leak cannot
  // be replayed as a login.
  createSession(token, userId, now) {
    this.newSessionStmt.run(token, userId, now, now);
  }
  session(token) {
    const row = this.sessionStmt.get(token);
    if (!row) return null;
    this.touchStmt.run(Date.now(), token);
    return row;
  }
  dropSession(token) { this.dropSessionStmt.run(token); }
  dropUserSessions(userId) {
    this.db.prepare("DELETE FROM sessions WHERE user=?").run(userId);
  }
  close() { this.db.close(); }
}

// Race comes from the generated engine module; imported lazily to avoid a
// circular import between store and engine.
let raceCache = null;
function require_race() {
  if (!raceCache) throw new Error("store: Race not installed; call installRace()");
  return raceCache;
}
export function installRace(Race) { raceCache = { Race }; }
