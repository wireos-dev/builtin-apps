import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openDatabase, schemaVersion } from "../src/sqlite.ts";

const MIGRATIONS = [
  "CREATE TABLE items (id TEXT PRIMARY KEY, name TEXT NOT NULL)",
  "ALTER TABLE items ADD COLUMN done INTEGER NOT NULL DEFAULT 0",
];

test("a new database gets every migration", () => {
  const db = openDatabase(":memory:", MIGRATIONS);
  expect(schemaVersion(db)).toBe(2);
  db.run("INSERT INTO items (id, name, done) VALUES ('a', 'x', 1)");
});

test("an old database gets only the migrations it lacks", () => {
  const dir = mkdtempSync(join(tmpdir(), "shared-sqlite-"));
  try {
    const path = join(dir, "data.db");
    openDatabase(path, MIGRATIONS.slice(0, 1)).close();
    const db = openDatabase(path, MIGRATIONS);
    expect(schemaVersion(db)).toBe(2);
    db.close();
    expect(() => openDatabase(path, MIGRATIONS.slice(0, 1))).toThrow(
      "newer than 1",
    );
  } finally {
    rmSync(dir, { recursive: true });
  }
});
