// Clock's settings, which ../settings.json declares to the system: their
// defaults here are the declaration's, as a test sees.

/** Each setting, with its default. A snooze of 9 minutes is the one of
 * iOS's Clock and of the first snoozing alarm clocks. */
export const CLOCK_SETTINGS: { showSeconds: boolean; snoozeMinutes: number } = {
  showSeconds: false,
  snoozeMinutes: 9,
};

export type ClockSettings = typeof CLOCK_SETTINGS;
