// The calendar's events in SQLite.

import type { Database } from "bun:sqlite";
import { openDatabase } from "../../shared/src/sqlite.ts";
import type {
  CalendarEvent,
  EventStore,
  EventTime,
  StoreRange,
} from "./events.ts";

const MIGRATIONS = [
  `CREATE TABLE events (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    notes TEXT NOT NULL,
    all_day INTEGER NOT NULL,
    start_ms INTEGER,
    end_ms INTEGER,
    time_zone TEXT,
    start_date TEXT,
    end_date TEXT,
    created_ms INTEGER NOT NULL,
    updated_ms INTEGER NOT NULL
  );
  CREATE INDEX events_by_time ON events (start_ms, end_ms);
  CREATE INDEX events_by_date ON events (start_date, end_date);`,
];

interface Row {
  id: string;
  title: string;
  notes: string;
  all_day: number;
  start_ms: number | null;
  end_ms: number | null;
  time_zone: string | null;
  start_date: string | null;
  end_date: string | null;
  created_ms: number;
  updated_ms: number;
}

function fromRow(row: Row): CalendarEvent {
  const time: EventTime =
    row.all_day !== 0
      ? {
          kind: "allDay",
          startDate: row.start_date ?? "",
          endDate: row.end_date ?? "",
        }
      : {
          kind: "timed",
          start: row.start_ms ?? 0,
          end: row.end_ms ?? 0,
          timeZone: row.time_zone ?? "UTC",
        };
  return {
    id: row.id,
    title: row.title,
    notes: row.notes,
    time,
    created: row.created_ms,
    updated: row.updated_ms,
  };
}

/** The events in an SQLite database. */
export class SqliteEventStore implements EventStore {
  private readonly db: Database;

  /** The database at `path`, which `:memory:` keeps only as long as the
   * process lives. */
  constructor(path: string) {
    this.db = openDatabase(path, MIGRATIONS);
  }

  get(id: string): CalendarEvent | undefined {
    const row = this.db
      .query<Row, { id: string }>("SELECT * FROM events WHERE id = $id")
      .get({ id });
    return row === null ? undefined : fromRow(row);
  }

  put(event: CalendarEvent): void {
    const { time } = event;
    const timed = time.kind === "timed";
    this.db
      .query(
        `INSERT OR REPLACE INTO events VALUES ($id, $title, $notes, $allDay,
          $start, $end, $zone, $startDate, $endDate, $created, $updated)`,
      )
      .run({
        id: event.id,
        title: event.title,
        notes: event.notes,
        allDay: timed ? 0 : 1,
        start: timed ? time.start : null,
        end: timed ? time.end : null,
        zone: timed ? time.timeZone : null,
        startDate: timed ? null : time.startDate,
        endDate: timed ? null : time.endDate,
        created: event.created,
        updated: event.updated,
      });
  }

  delete(id: string): boolean {
    return (
      this.db.query("DELETE FROM events WHERE id = $id").run({ id }).changes > 0
    );
  }

  overlapping(range: StoreRange): CalendarEvent[] {
    return this.db
      .query<Row, Record<string, string | number>>(
        `SELECT * FROM events WHERE
          (all_day = 0 AND start_ms < $end
            AND (end_ms > $start OR start_ms >= $start))
          OR (all_day = 1 AND start_date <= $endDate AND end_date >= $startDate)`,
      )
      .all({ ...range })
      .map(fromRow);
  }

  search(text: string, limit: number): CalendarEvent[] {
    const pattern = `%${text.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    return this.db
      .query<Row, { pattern: string; limit: number }>(
        `SELECT * FROM events
          WHERE title LIKE $pattern ESCAPE '\\' OR notes LIKE $pattern ESCAPE '\\'
          ORDER BY COALESCE(start_ms, unixepoch(start_date) * 1000) DESC
          LIMIT $limit`,
      )
      .all({ pattern, limit })
      .map(fromRow);
  }
}
