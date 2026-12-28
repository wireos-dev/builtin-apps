// An SQLite database whose schema has a version, which migrations move
// forward. What the apps keep their data in.

import { Database } from "bun:sqlite";

/**
 * Opens the database at `path`, `:memory:` for one that lives as long
 * as the process, and brings its schema to the newest version: each of
 * `migrations` is the SQL that moves it from the version of its index to
 * the next, run in a transaction of its own. Throws if the database's
 * schema is newer than the migrations know.
 */
export function openDatabase(
  path: string,
  migrations: readonly string[],
): Database {
  const db = new Database(path, { strict: true, create: true });
  db.run("PRAGMA foreign_keys = ON");
  db.run(
    "CREATE TABLE IF NOT EXISTS schema_version (version INTEGER NOT NULL)",
  );
  const row = db
    .query<{ version: number }, []>("SELECT version FROM schema_version")
    .get();
  if (row === null) {
    db.run("INSERT INTO schema_version (version) VALUES (0)");
  }
  const version = row?.version ?? 0;
  if (version > migrations.length) {
    db.close();
    throw new Error(
      `the database's schema is version ${version}, newer than ${migrations.length}`,
    );
  }
  migrations.slice(version).forEach((sql, index) => {
    db.transaction(() => {
      db.run(sql);
      db.query("UPDATE schema_version SET version = $version").run({
        version: version + index + 1,
      });
    })();
  });
  return db;
}

/** The version of the schema of `db`. */
export function schemaVersion(db: Database): number {
  return (
    db
      .query<{ version: number }, []>("SELECT version FROM schema_version")
      .get()?.version ?? 0
  );
}
