// What keeps a tool's result within one message of the system channel,
// 64 KiB, which carries the result twice: as structured content, and as
// the same JSON in text, where every quote and backslash is escaped
// once more. No viewwire and no wireos here.

/** The most characters of an item's notes a result shows: picked, a few
 * paragraphs, so that a list of items keeps room for many of them in
 * `RESULT_BUDGET`. */
export const SHOWN_NOTES = 2000;

/** The most bytes of JSON a list of items takes in a result: with its
 * copy in text, at most three times this, well within a message. */
export const RESULT_BUDGET = 16 * 1024;

/** `notes` as a result shows them: cut to `SHOWN_NOTES` characters, with
 * the length of the whole when they are cut. */
export function shownNotes(notes: string): {
  notes: string;
  notesLength?: number;
} {
  return notes.length <= SHOWN_NOTES
    ? { notes }
    : { notes: notes.slice(0, SHOWN_NOTES), notesLength: notes.length };
}

/** As many of `items`, from the first, as fit in `budget` bytes of
 * JSON, and whether any were left out. The first is always taken: one
 * item fits a message on its own. */
export function fitted<T>(
  items: readonly T[],
  budget = RESULT_BUDGET,
): { items: T[]; more: boolean } {
  const encoder = new TextEncoder();
  const taken: T[] = [];
  let used = 2;
  for (const item of items) {
    used += encoder.encode(JSON.stringify(item)).length + 1;
    if (used > budget && taken.length > 0) {
      return { items: taken, more: true };
    }
    taken.push(item);
  }
  return { items: taken, more: false };
}
