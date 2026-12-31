// Weather's settings, which ../settings.json declares to the system:
// their defaults here are the declaration's, as a test sees.

/** Each setting, with its default. */
export const WEATHER_SETTINGS: {
  units: "auto" | "celsius" | "fahrenheit";
} = {
  units: "auto",
};

export type WeatherSettings = typeof WEATHER_SETTINGS;
