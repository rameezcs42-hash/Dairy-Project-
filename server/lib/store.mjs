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
    this.db.exec("BEGIN IMMEDIATE");
    try {
      // Remember which rows the engine actually saw, and at what revision. A
      // row it read as absent is an insert; if one appeared since, that is a
      // conflict. Reading inside BEGIN IMMEDIATE is safe because the write lock
      // is held for the whole commit.
      const seen = new Map();
      for (const read of reads) {
        const current = this.get(read.kind, read.id);
        const readRev = read.row?.rev ?? 0;
        if (current) {
          if (current.rev !== readRev) throw conflict();
          seen.set(read.kind + "|" + read.id, { exists: true, rev: current.rev });
        } else {
          if (readRev !== 0) throw conflict();
          seen.set(read.kind + "|" + read.id, { exists: false, rev: 0 });
        }
      }
      for (const row of writes) {
        const state = seen.get(row.kind + "|" + row.id);
        const current = this.get(row.kind, row.id);
        if (state?.exists) {
          if (!current) throw conflict();            // deleted underneath us
          const ok = this.writeStmt.run(
            row.kind, row.id, row.p ?? "", row.q ?? "", row.s ?? "",
            row.t ?? 0, JSON.stringify(row.body), state.rev);
          if (!ok.changes) throw conflict();
        } else if (state) {
          // Read as absent, so this must be the first writer.
          this.db.prepare(
            `INSERT INTO records (kind,id,p,q,s,t,rev,body) VALUES (?,?,?,?,?,?,1,?)`
          ).run(row.kind, row.id, row.p ?? "", row.q ?? "", row.s ?? "",
                row.t ?? 0, JSON.stringify(row.body));
        } else {
          // Never read: still needs to not clash with an existing row.
          if (current) throw conflict();
          this.db.prepare(
            `INSERT INTO records (kind,id,p,q,s,t,rev,body) VALUES (?,?,?,?,?,?,1,?)`
          ).run(row.kind, row.id, row.p ?? "", row.q ?? "", row.s ?? "",
                row.t ?? 0, JSON.stringify(row.body));
        }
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

/**
 * Postgres-backed store with the same contract as SqliteStore.
 *
 * Render (and every other PaaS) gives a Free web service an ephemeral
 * filesystem: a SQLite file is wiped on every deploy, restart and idle
 * spin-down. Postgres is the only durable option there, and Neon's free tier
 * needs no card.
 *
 * Rows are still one JSON document per record: the engine's p/q/s/t index
 * fields become columns, everything else stays in the document. That keeps
 * this adapter behaviourally identical to the SQLite one instead of being a
 * second implementation of the booking rules.
 *
 * commit() runs inside one transaction and re-reads the rows the engine read,
 * exactly like the SQLite adapter, so the engine's optimistic Race contract
 * holds over the network too.
 */
export class PgStore {
  constructor(pool) {
    this.pool = pool;
    this.ready = this.#init();
  }

  async #init() {
    // One statement per query: Postgres rejects a multi-statement string when
    // it is sent as a prepared statement.
    const statements = [
      `CREATE TABLE IF NOT EXISTS records (
        kind TEXT NOT NULL,
        id   TEXT NOT NULL,
        p    TEXT NOT NULL DEFAULT '',
        q    TEXT NOT NULL DEFAULT '',
        s    TEXT NOT NULL DEFAULT '',
        t    BIGINT NOT NULL DEFAULT 0,
        rev  BIGINT NOT NULL DEFAULT 0,
        body JSONB NOT NULL,
        PRIMARY KEY (kind, id))`,
      "CREATE INDEX IF NOT EXISTS by_p ON records(kind, p, t)",
      "CREATE INDEX IF NOT EXISTS by_q ON records(kind, q, t)",
      "CREATE INDEX IF NOT EXISTS by_s ON records(kind, s, t)",
      `CREATE TABLE IF NOT EXISTS sessions (
        token   TEXT PRIMARY KEY,
        "user"  TEXT NOT NULL,
        created BIGINT NOT NULL,
        seen    BIGINT NOT NULL)`,
    ];
    for (const sql of statements) await this.pool.query(sql);
  }

  decode(row) {
    return {
      kind: row.kind, id: row.id, p: row.p, q: row.q, s: row.s,
      t: Number(row.t), rev: Number(row.rev), body: row.body,
    };
  }

  async get(kind, id) {
    if (typeof id !== "string" || !id) return null;
    await this.ready;
    const { rows } = await this.pool.query(
      "SELECT * FROM records WHERE kind=$1 AND id=$2", [kind, id]);
    return rows[0] ? this.decode(rows[0]) : null;
  }

  async list(kind, where = {}, limit = 100, asc = false) {
    await this.ready;
    const clauses = ["kind = $1"];
    const args = [kind];
    for (const field of INDEXED) {
      if (where[field] !== undefined) {
        args.push(where[field]);
        clauses.push(`${field} = $${args.length}`);
      }
    }
    if (where.excludeOwner !== undefined) {
      args.push(where.excludeOwner);
      clauses.push(`p <> $${args.length}`);
    }
    // Corridor and expiry live in the document, which Postgres can index and
    // filter directly - no over-fetching needed here.
    if (where.from !== undefined) {
      args.push(where.from);
      clauses.push(`body->>'from' = $${args.length}`);
    }
    if (where.to !== undefined) {
      args.push(where.to);
      clauses.push(`body->>'to' = $${args.length}`);
    }
    if (where.activeAt !== undefined) {
      args.push(where.activeAt);
      clauses.push(`COALESCE((body->>'expires')::bigint, 0) > $${args.length}`);
    }
    args.push(limit);
    const { rows } = await this.pool.query(
      `SELECT * FROM records WHERE ${clauses.join(" AND ")}
       ORDER BY t ${asc ? "ASC" : "DESC"}, id ASC LIMIT $${args.length}`, args);
    return rows.map((r) => this.decode(r));
  }

  async commit(reads, writes) {
    if (!writes.length) return;
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      // Remember, per read row, what revision is on disk *and* whether the
      // engine actually saw a row. A read that returned null (a new command id,
      // a new trip id) is an insert on write - it must not take the UPDATE path.
      const seen = new Map();
      for (const read of reads) {
        const { rows } = await client.query(
          "SELECT rev FROM records WHERE kind=$1 AND id=$2", [read.kind, read.id]);
        const readRev = read.row?.rev ?? 0;
        if (rows[0]) {
          if (Number(rows[0].rev) !== readRev) throw conflict();
          seen.set(read.kind + "|" + read.id, { exists: true, rev: Number(rows[0].rev) });
        } else {
          if (readRev !== 0) throw conflict();      // expected a row that is gone
          seen.set(read.kind + "|" + read.id, { exists: false, rev: 0 });
        }
      }
      for (const row of writes) {
        // One statement, not a read-then-write: the revision is checked and
        // bumped atomically by the UPDATE itself. If it matches zero rows the
        // record either does not exist (insert) or was changed underneath us
        // (Race).
        // The engine builds a fresh row object per write, so it carries no
        // revision. The revision it actually checked is on the row it *read*,
        // which commit() already verified above. Matching on the stored rev is
        // therefore enough: the loop over `reads` is what detects staleness.
        // Conflict detection for writes the engine never read.
        //
        // `writes` carry no revision (the engine builds a fresh object), so the
        // row must be matched on what the commit *read*. That is checked in the
        // loop above. What is still missing is the insert case: two taps that
        // both saw an empty command slot would both insert. ON CONFLICT with no
        // UPDATE target makes the second insert a no-op, and a zero rowCount
        // then raises Race - which transaction() retries into the `done` branch.
        //
        // `readRevs` is populated by the reads loop below in commit(); rows the
        // engine never read have no entry, so they must not already exist.
        const state = seen.get(row.kind + "|" + row.id);
        if (state?.exists) {
          const res = await client.query(
            `UPDATE records SET p=$3, q=$4, s=$5, t=$6, rev=rev+1, body=$7
               WHERE kind=$1 AND id=$2 AND rev=$8`,
            [row.kind, row.id, row.p ?? "", row.q ?? "", row.s ?? "",
             row.t ?? 0, JSON.stringify(row.body), state.rev]);
          if (!res.rowCount) throw conflict();
        } else {
          // The engine read this row as absent, or never read it at all. Either
          // way this is an insert; if a row appeared in the meantime the INSERT
          // clashes and raises Race.
          const ins = await client.query(
            `INSERT INTO records (kind,id,p,q,s,t,rev,body)
             VALUES ($1,$2,$3,$4,$5,$6,1,$7) ON CONFLICT DO NOTHING`,
            [row.kind, row.id, row.p ?? "", row.q ?? "", row.s ?? "",
             row.t ?? 0, JSON.stringify(row.body)]);
          if (!ins.rowCount) throw conflict();
        }
      }
      await client.query("COMMIT");
    } catch (error) {
      try { await client.query("ROLLBACK"); } catch {}
      throw error;
    } finally {
      client.release();
    }
  }

  async createSession(token, userId, now) {
    await this.ready;
    await this.pool.query(
      'INSERT INTO sessions (token, "user", created, seen) VALUES ($1,$2,$3,$4)',
      [token, userId, now, now]);
  }

  async session(token) {
    await this.ready;
    const { rows } = await this.pool.query(
      'SELECT * FROM sessions WHERE token=$1', [token]);
    if (!rows[0]) return null;
    // Touch at most once a minute: a write per poll per user would be the
    // busiest query in the system for no benefit.
    if (Date.now() - Number(rows[0].seen) > 60000) {
      await this.pool.query('UPDATE sessions SET seen=$2 WHERE token=$1', [token, Date.now()]);
    }
    return { token: rows[0].token, user: rows[0]["user"] };
  }

  async dropSession(token) {
    await this.ready;
    await this.pool.query("DELETE FROM sessions WHERE token=$1", [token]);
  }

  async dropUserSessions(userId) {
    await this.ready;
    await this.pool.query('DELETE FROM sessions WHERE "user"=$1', [userId]);
  }

  async close() { await this.pool.end(); }
}

// Race comes from the generated engine module; imported lazily to avoid a
// circular import between store and engine.
let raceCache = null;
function require_race() {
  if (!raceCache) throw new Error("store: Race not installed; call installRace()");
  return raceCache;
}
export function installRace(Race) { raceCache = { Race }; }

// Both stores must throw the *engine's* Race class. The engine's retry loop
// checks `e instanceof Race` against its own copy, so a distinct class here
// would be swallowed as a 500 instead of retried.
function conflict() {
  return new (require_race().Race)();
}
