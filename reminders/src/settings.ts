// The reminders' settings, which ../settings.json declares to the
// system: their defaults here are the declaration's, as a test sees.

/** Each setting, with its default. */
export const REMINDERS_SETTINGS: { showCompleted: boolean } = {
  showCompleted: false,
};

export type RemindersSettings = typeof REMINDERS_SETTINGS;
