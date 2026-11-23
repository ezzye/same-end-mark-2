import { DatabaseSync } from "node:sqlite";
import { chmodSync, lstatSync, mkdirSync, statfsSync } from "node:fs";
import { join } from "node:path";
import { DEFAULT_BUDGET, MAX_ASSET } from "./disk-policy.mjs";

/** The profile path is supplied by Electron. No renderer argument becomes a filesystem path. */
export function openStore(directory) {
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  if (!lstatSync(directory).isDirectory()) throw Error("Invalid room storage directory.");
  const filename = join(directory, "pages.sqlite");
  for (const suffix of ["", "-journal", "-wal", "-shm"]) {
    const stat = lstatSync(filename + suffix, { throwIfNoEntry: false });
    if (stat && (!stat.isFile() || stat.nlink !== 1)) throw Error("Unexpected file in room storage.");
  }
  const db = new DatabaseSync(filename);
  try {
    if (process.platform !== "win32") chmodSync(filename, 0o600);
    db.exec(`PRAGMA trusted_schema=OFF; PRAGMA synchronous=FULL; PRAGMA secure_delete=ON;
      PRAGMA auto_vacuum=FULL;
      CREATE TABLE IF NOT EXISTS pages(room TEXT PRIMARY KEY, source TEXT NOT NULL, manifest TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS objects(room TEXT NOT NULL, hash TEXT NOT NULL, committed INTEGER NOT NULL,
        bytes BLOB NOT NULL, PRIMARY KEY(room,hash)) WITHOUT ROWID;
      CREATE TABLE IF NOT EXISTS deleted_rooms(room TEXT PRIMARY KEY) WITHOUT ROWID;
      CREATE TABLE IF NOT EXISTS settings(id INTEGER PRIMARY KEY CHECK(id=1), budget INTEGER NOT NULL);`);
    if (!db.prepare("PRAGMA table_info(pages)").all().some(c => c.name === "partial")) {
      db.exec("ALTER TABLE pages ADD COLUMN partial INTEGER NOT NULL DEFAULT 0");
    }
    db.prepare("INSERT OR IGNORE INTO settings VALUES(1,?)").run(DEFAULT_BUDGET);
    db.exec("DELETE FROM objects WHERE committed=0");
  } catch (error) { db.close(); throw error; }
  const sql = statement => db.prepare(statement);
  const deleted = room => Boolean(sql("SELECT 1 FROM deleted_rooms WHERE room=?").get(room));
  const writable = room => { if (deleted(room)) throw Error("This room has been deleted."); };
  const budget = () => sql("SELECT budget FROM settings").get().budget;
  const usage = () => sql("SELECT coalesce(sum(length(bytes)),0) AS size FROM objects").get().size;
  const diskFree = () => {
    const fs = statfsSync(directory);
    return Math.min(Number.MAX_SAFE_INTEGER, fs.bavail * fs.bsize);
  };
  return {
    close: () => db.close(), budget, usage, diskFree, deleted,
    discardStaged: room => sql("DELETE FROM objects WHERE room=? AND committed=0").run(room),
    /** Removes a page and every byte held for it. */
    purge(room) {
      db.exec("BEGIN IMMEDIATE");
      try {
        sql("DELETE FROM objects WHERE room=?").run(room);
        sql("DELETE FROM pages WHERE room=?").run(room);
        sql("INSERT OR IGNORE INTO deleted_rooms VALUES(?)").run(room);
        db.exec("COMMIT");
      }
      catch (error) { db.exec("ROLLBACK"); throw error; }
    },
    setBudget: value => sql("UPDATE settings SET budget=?").run(value),
    pages: () => sql("SELECT room,source,manifest,partial FROM pages").all(),
    sizes: room => new Map(sql("SELECT hash,length(bytes) AS size FROM objects WHERE room=?").all(room).map(r => [r.hash,r.size])),
    otherUsage: room => sql("SELECT coalesce(sum(length(bytes)),0) AS size FROM objects WHERE committed=1 AND room!=?").get(room).size,
    bytes: (room, hash) => sql("SELECT bytes FROM objects WHERE room=? AND hash=?").get(room,hash)?.bytes,
    reserve(bytes) {
      if (diskFree() < bytes * 2 + 16 * 1024 * 1024) throw Error("There is insufficient free disk space.");
    },
    receive(room,hash,bytes) {
      writable(room);
      if (usage()+bytes.length>budget()) throw Error("The keeper budget is full.");
      this.reserve(bytes.length);
      sql("INSERT INTO objects VALUES(?,?,1,?) ON CONFLICT(room,hash) DO UPDATE SET committed=1").run(room,hash,bytes);
    },
    has(room,hash) { return !!sql("SELECT 1 AS present FROM objects WHERE room=? AND hash=?").get(room,hash); },
    stage(room, hash, bytes) {
      writable(room);
      if (usage() + bytes.byteLength > budget() + MAX_ASSET) throw Error("The keeper's staging space is full.");
      this.reserve(bytes.byteLength);
      sql("INSERT OR IGNORE INTO objects VALUES(?,?,0,?)").run(room,hash,bytes);
    },
    publish(room, source, manifest, posts, refs, partial=false) {
      db.exec("BEGIN IMMEDIATE");
      try {
        writable(room);
        const put = sql("INSERT INTO objects VALUES(?,?,1,?) ON CONFLICT(room,hash) DO UPDATE SET committed=1,bytes=excluded.bytes");
        for (const [hash,bytes] of posts) put.run(room,hash,bytes);
        const keep = sql("UPDATE objects SET committed=1 WHERE room=? AND hash=?");
        const drop = sql("DELETE FROM objects WHERE room=? AND hash=?");
        for (const {hash} of sql("SELECT hash FROM objects WHERE room=?").all(room)) {
          if (refs.has(hash)) keep.run(room,hash);
          else drop.run(room,hash);
        }
        sql("INSERT OR REPLACE INTO pages(room,source,manifest,partial) VALUES(?,?,?,?)").run(room,source,JSON.stringify(manifest),partial?1:0);
        db.exec("COMMIT");
      } catch (error) { db.exec("ROLLBACK"); throw error; }
    },
  };
}
