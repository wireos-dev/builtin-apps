// The notes' settings, which ../settings.json declares to the system:
// their defaults here are the declaration's, as a test sees.

/** Each setting, with its default. */
export const NOTES_SETTINGS: { fontSize: number; newNoteStartsWith: string } = {
  fontSize: 16,
  newNoteStartsWith: "title",
};

export type NotesSettings = typeof NOTES_SETTINGS;

/** What a new note starts as: its first line a title, a heading, or
 * body text, empty. */
export function newNoteText(startsWith: string): string {
  switch (startsWith) {
    case "heading":
      return "## ";
    case "body":
      return "";
    default:
      return "# ";
  }
}
