// The reminders in SQLite.

import type { Database } from "bun:sqlite";
import { openDatabase } from "../../shared/src/sqlite.ts";
import type { Due, Reminder, ReminderStore } from "./reminders.ts";

const MIGRATIONS = [
  `CREATE TABLE reminders (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    notes TEXT NOT NULL,
    due_date TEXT,
    due_ms INTEGER,
    time_zone TEXT,
    alarm INTEGER NOT NULL,
    completed_ms INTEGER,
    created_ms INTEGER NOT NULL,
    updated_ms INTEGER NOT NULL
  );
  CREATE INDEX reminders_by_alarm ON reminders (due_ms) WHERE alarm = 1;`,
];

interface Row {
  id: string;
  title: string;
  notes: string;
  due_date: string | null;
  due_ms: number | null;
  time_zone: string | null;
  alarm: number;
  completed_ms: number | null;
  created_ms: number;
  updated_ms: number;
}

function fromRow(row: Row): Reminder {
  const due: Due | null =
    row.due_ms !== null
      ? { kind: "time", at: row.due_ms, timeZone: row.time_zone ?? "UTC" }
      : row.due_date !== null
        ? { kind: "date", date: row.due_date }
        : null;
  return {
    id: row.id,
    title: row.title,
    notes: row.notes,
    due,
    alarm: row.alarm !== 0,
    completed: row.completed_ms,
    created: row.created_ms,
    updated: row.updated_ms,
  };
}

/** The reminders in an SQLite database. */
export class SqliteReminderStore implements ReminderStore {
  private readonly db: Database;

  /** The database at `path`; `:memory:` lasts as long as the process. */
  constructor(path: string) {
    this.db = openDatabase(path, MIGRATIONS);
  }

  get(id: string): Reminder | undefined {
    const row = this.db
      .query<Row, { id: string }>("SELECT * FROM reminders WHERE id = $id")
      .get({ id });
    return row === null ? undefined : fromRow(row);
  }

  put(reminder: Reminder): void {
    const { due } = reminder;
    this.db
      .query(
        `INSERT OR REPLACE INTO reminders VALUES ($id, $title, $notes,
          $dueDate, $dueMs, $zone, $alarm, $completed, $created, $updated)`,
      )
      .run({
        id: reminder.id,
        title: reminder.title,
        notes: reminder.notes,
        dueDate: due?.kind === "date" ? due.date : null,
        dueMs: due?.kind === "time" ? due.at : null,
        zone: due?.kind === "time" ? due.timeZone : null,
        alarm: reminder.alarm ? 1 : 0,
        completed: reminder.completed,
        created: reminder.created,
        updated: reminder.updated,
      });
  }

  delete(id: string): boolean {
    return (
      this.db.query("DELETE FROM reminders WHERE id = $id").run({ id })
        .changes > 0
    );
  }

  all(): Reminder[] {
    return this.db.query<Row, []>("SELECT * FROM reminders").all().map(fromRow);
  }

  alarms(after: number, until: number): Reminder[] {
    return this.db
      .query<Row, { after: number; until: number }>(
        `SELECT * FROM reminders WHERE alarm = 1 AND completed_ms IS NULL
          AND due_ms > $after AND due_ms <= $until`,
      )
      .all({ after, until })
      .map(fromRow);
  }

  search(text: string, limit: number): Reminder[] {
    const pattern = `%${text.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    return this.db
      .query<Row, { pattern: string; limit: number }>(
        `SELECT * FROM reminders
          WHERE title LIKE $pattern ESCAPE '\\' OR notes LIKE $pattern ESCAPE '\\'
          ORDER BY created_ms DESC LIMIT $limit`,
      )
      .all({ pattern, limit })
      .map(fromRow);
  }
}
