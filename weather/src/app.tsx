// Weather's screen: the user's places, a field that finds another, and
// the place chosen: its weather now, the next hours, and the week; what
// failed, if a fetch did; and the question asked before an AI agent
// changes the places.

import {
  type App,
  type Capabilities,
  type Commands,
  FieldId,
  type Font,
  Insets,
  type View,
  type ViewportSize,
  hex,
  unreachable,
} from "viewwire";
import { views } from "viewwire/jsx";
import { Settings } from "wireos";
import { Questions } from "../../shared/src/confirm.ts";
import { parseDate } from "../../shared/src/dates.ts";
import { QuestionSheet, sheetWidth } from "../../shared/src/question.tsx";
import {
  type Region,
  formatDay,
  formatTime,
  regionOf,
} from "../../shared/src/region.ts";
import { Lines } from "../../shared/src/lines.tsx";
import { STEP } from "../../shared/src/stepper.tsx";
import { PHONE_WIDTH, buttonPadding } from "../../shared/src/touch.ts";
import { WEATHER_SETTINGS, type WeatherSettings } from "./settings.ts";
import {
  DEFAULT_PLACE,
  type Day,
  type Forecast,
  type Hour,
  type NewPlace,
  type Place,
  type TemperatureUnit,
  type Weather,
  describe,
  forecastOf,
  formatTemperature,
  formatWind,
  glyphOf,
  unitOf,
} from "./weather.ts";

export type Msg =
  | { readonly kind: "choose"; readonly id: string }
  | { readonly kind: "search"; readonly text: string }
  | { readonly kind: "find" }
  | { readonly kind: "add"; readonly index: number }
  | { readonly kind: "remove"; readonly id: string }
  | { readonly kind: "retry" }
  | { readonly kind: "answer"; readonly yes: boolean }
  | { readonly kind: "ignore" }
  | { readonly kind: "changed" };

const { Button, Column, Label, Row, Scroll, Stack, TextField } = views<Msg>();

const WHITE = hex(0xffffff);
const TEXT = hex(0x1c1c1e);
const SECONDARY = hex(0x8e8e93);
const SEPARATOR = hex(0xe5e5ea);
const ACCENT = hex(0x2f80ed);
const RED = hex(0xff3b30);
const FIELD = hex(0xf2f2f7);
/** The card's colors: a day sky, a night sky, and a wet one. */
const DAY_SKY = hex(0x3a8ee6);
const NIGHT_SKY = hex(0x1f2d4d);
const WET_SKY = hex(0x5b6b7f);
const ON_SKY = hex(0xffffff);
const ON_SKY_SECONDARY = hex(0xdce8f7);
const SELECTED = { ...STEP, background: ACCENT, text: WHITE };
const DANGER = { ...STEP, text: RED };

const TITLE_FONT: Font = { size: 28, weight: 700 };
const ROW_FONT: Font = { size: 16 };
const SMALL_FONT: Font = { size: 12 };
const SECTION_FONT: Font = { size: 13, weight: 600 };

// The measures here are in logical pixels, picked near those of Apple's
// Weather; nothing was measured for them unless a comment says so.

/** The card's text: the place, the glyph of the sky, the temperature,
 * and what the sky is. */
const CARD_PLACE_FONT: Font = { size: 26, weight: 500 };
const CARD_GLYPH_FONT: Font = { size: 44 };
const CARD_TEMPERATURE_FONT: Font = { size: 72, weight: 200 };
const CARD_SKY_FONT: Font = { size: 18 };
/** The glyph of an hour's sky, and of a day's. */
const HOUR_GLYPH_FONT: Font = { size: 22 };
const DAY_GLYPH_FONT: Font = { size: 20 };
/** The box that says a fetch failed: red's tint. */
const FAILURE_BACKGROUND = hex(0xffe5e3);

/** The space around the screen's content, and between its parts. */
const MARGIN = 16;
const GAP = 10;
/** The space between a section's title and its contents, and between
 * the buttons of a row of places. */
const SECTION_GAP = 6;
/** The space between the parts of a place: the card, the hours, and the
 * days. */
const PLACE_GAP = 12;
/** The space between a row's parts. */
const ROW_GAP = 8;
/** The corners of a text field, and of a box, an hour, and the days. */
const FIELD_RADIUS = 8;
const BOX_RADIUS = 10;
/** The card of the weather now: the space inside it, its corners, and
 * between its lines. */
const CARD_PADDING = 20;
const CARD_RADIUS = 16;
const CARD_GAP = 4;
/** An hour: the space between hours, between an hour's lines, and
 * around them. */
const HOUR_GAP = 4;
const HOUR_PADDING = 6;
/** A day's row: the space around it, the hairline between two, and how
 * wide its day is, "Today" in `ROW_FONT`. */
const DAY_PADDING = 10;
const SEPARATOR_HEIGHT = 1;
const DAY_WIDTH = 64;
/** The space inside the box that says a fetch failed, and about how
 * wide its Try Again is with the gap: its text, about 70 on the web
 * display, its padding, and 8. */
const FAILURE_PADDING = 12;
const TRY_AGAIN_WIDTH = 110;

const FILL = { width: "fill", height: "fill" } as const;
const FILL_WIDTH = { width: "fill", height: "fit" } as const;

/** How often the app looks whether the forecast shown is stale: picked,
 * a small part of `REFRESH_MS`, and as often as a fetch that failed is
 * tried again by itself. */
const CHECK_MS = 30_000;
/** How many of the next hours are shown, and how wide each is. */
const SHOWN_HOURS = 12;
const HOUR_WIDTH = 56;
/** The lowest code of WMO's table that is wet: drizzle, rain, snow, and
 * storms are 51 and above (https://open-meteo.com/en/docs). */
const FIRST_WET_CODE = 51;
/** A chance of rain below this is not shown, as Apple's Weather leaves
 * it out: picked. */
const SHOWN_CHANCE = 20;

/** Where the hour and the minute are in a local time as Open-Meteo
 * writes it, ISO 8601's "2026-12-31T19:15". */
const HOUR_CHARACTERS = [11, 13] as const;
const MINUTE_CHARACTERS = [14, 16] as const;

/** The attribution Open-Meteo's licence asks for next to its data
 * (https://open-meteo.com/en/licence). */
export const ATTRIBUTION = "Weather data by Open-Meteo.com";
/** What the screen says while WireOS knows nothing of where the user is
 * (open question 13 in WireOS's docs/open-questions.md). */
export const NO_LOCATION =
  "WireOS does not know where you are yet: search for your city.";

/** What a search for a place has come to. */
type Search =
  | { readonly kind: "idle" }
  | { readonly kind: "searching" }
  | { readonly kind: "found"; readonly places: readonly NewPlace[] }
  | { readonly kind: "failed"; readonly error: string };

export interface WeatherAppOptions {
  readonly settings?: Settings<WeatherSettings>;
  readonly questions?: Questions;
}

/** Weather's screen over `weather`. */
export class WeatherApp implements App<Msg> {
  private region: Region = regionOf();
  readonly settings: Settings<WeatherSettings>;
  readonly questions: Questions;
  private chosen: string | undefined;
  private query = "";
  private search: Search = { kind: "idle" };
  private send: ((message: Msg) => void) | undefined;
  /** The screen's width until the display says it: a tablet's, picked. */
  private width = 800;
  readonly searchField = FieldId.create();

  constructor(
    readonly weather: Weather,
    options: WeatherAppOptions = {},
  ) {
    this.settings = options.settings ?? Settings.local(WEATHER_SETTINGS);
    this.questions = options.questions ?? new Questions();
  }

  connect(send: (message: Msg) => void): void {
    this.send = send;
    this.weather.onChange(() => send({ kind: "changed" }));
    this.settings.onChange(() => send({ kind: "changed" }));
    this.questions.onChange(() => send({ kind: "changed" }));
    this.refreshIfStale();
  }

  /** The place shown: the one chosen, or else the first. */
  get shown(): Place | undefined {
    const places = this.weather.places();
    return places.find((place) => place.id === this.chosen) ?? places[0];
  }

  /** The language places are named in, the user's. */
  get language(): string {
    return this.region.locale.split("-")[0] ?? "en";
  }

  private get unit(): TemperatureUnit {
    const unit = this.settings.get("units");
    return unit === "auto" ? unitOf(this.region.locale) : unit;
  }

  capabilitiesChanged(capabilities: Capabilities): void {
    this.region = regionOf(capabilities.region);
  }

  viewportChanged(viewport: ViewportSize): void {
    this.width = viewport[0];
  }

  /** How wide a line of text across the screen may be. */
  private get lineWidth(): number {
    return this.width - 2 * MARGIN;
  }

  /** The padding of the buttons: larger on a phone, for a finger. */
  private get padding(): Insets | undefined {
    return buttonPadding(this.width);
  }

  tickInterval(): number {
    return CHECK_MS;
  }

  tick(): void {
    this.refreshIfStale();
  }

  /** Fetches the forecast shown if it is stale; what comes of it is
   * shown when the weather tells of its change. */
  private refreshIfStale(): void {
    const place = this.shown;
    if (place !== undefined && this.weather.stale(place.id)) {
      this.refresh(place);
    }
  }

  private refresh(place: Place): void {
    this.weather.refresh(place).catch((error: unknown) => {
      console.error(`weather: ${place.name}: ${String(error)}`);
    });
  }

  update(message: Msg, commands: Commands<Msg>): void {
    switch (message.kind) {
      case "choose":
        this.chosen = message.id;
        this.refreshIfStale();
        break;
      case "search":
        this.query = message.text;
        if (message.text.trim() === "") {
          this.search = { kind: "idle" };
        }
        break;
      case "find":
        this.find();
        break;
      case "add": {
        const found =
          this.search.kind === "found"
            ? this.search.places[message.index]
            : undefined;
        if (found !== undefined) {
          try {
            this.chosen = this.weather.add(found).id;
            this.query = "";
            this.search = { kind: "idle" };
            this.refreshIfStale();
          } catch (error) {
            this.search = { kind: "failed", error: String(error) };
          }
        }
        commands.focusField(this.searchField);
        break;
      }
      case "remove":
        this.weather.remove(message.id);
        this.refreshIfStale();
        break;
      case "retry": {
        const place = this.shown;
        if (place !== undefined) {
          this.refresh(place);
        }
        break;
      }
      case "answer":
        this.questions.answer(message.yes);
        break;
      case "ignore":
      case "changed":
        break;
      default:
        unreachable(message);
    }
  }

  private find(): void {
    const query = this.query.trim();
    if (query === "") {
      return;
    }
    this.search = { kind: "searching" };
    this.weather.search(query, this.language).then(
      (places) => {
        if (this.query.trim() === query) {
          this.search = { kind: "found", places };
          this.send?.({ kind: "changed" });
        }
      },
      (error: unknown) => {
        if (this.query.trim() === query) {
          const message =
            error instanceof Error ? error.message : String(error);
          this.search = { kind: "failed", error: message };
          this.send?.({ kind: "changed" });
        }
      },
    );
  }

  view(): View<Msg> {
    const shown = this.shown;
    return (
      <Stack sizing={FILL} style={{ backgroundColor: WHITE }}>
        <Column sizing={FILL} gap={GAP} padding={Insets.all(MARGIN)}>
          <Label font={TITLE_FONT} color={ACCENT} sizing={FILL_WIDTH}>
            Weather
          </Label>
          {this.placesRow(shown)}
          {this.searchArea()}
          {shown === undefined ? (
            <Label font={ROW_FONT} color={SECONDARY}>
              No Places: search for a city
            </Label>
          ) : (
            <Scroll sizing={FILL}>{this.placeView(shown)}</Scroll>
          )}
        </Column>
        {this.questions.current !== undefined && (
          <QuestionSheet
            question={this.questions.current}
            width={sheetWidth(this.width)}
            onAnswer={(yes): Msg => ({ kind: "answer", yes })}
            ignore={{ kind: "ignore" }}
          />
        )}
      </Stack>
    );
  }

  private placesRow(shown: Place | undefined): View<Msg> {
    const places = this.weather.places();
    const onlyDefault =
      places.length === 1 &&
      places[0]?.latitude === DEFAULT_PLACE.latitude &&
      places[0]?.longitude === DEFAULT_PLACE.longitude;
    return (
      <Column gap={SECTION_GAP} sizing={FILL_WIDTH}>
        <Scroll axis="horizontal" sizing={FILL_WIDTH}>
          <Row gap={SECTION_GAP}>
            {places.map((place) => (
              <Button
                padding={this.padding}
                colors={place.id === shown?.id ? SELECTED : STEP}
                onTap={{ kind: "choose", id: place.id }}
              >
                {place.name}
              </Button>
            ))}
          </Row>
        </Scroll>
        {onlyDefault && (
          <Lines
            text={NO_LOCATION}
            width={this.lineWidth}
            font={SMALL_FONT}
            color={SECONDARY}
          />
        )}
      </Column>
    );
  }

  private searchArea(): View<Msg> {
    const search = this.search;
    return (
      <Column gap={SECTION_GAP} sizing={FILL_WIDTH}>
        <TextField
          id={this.searchField}
          text={this.query}
          placeholder="Search for a City"
          font={ROW_FONT}
          color={TEXT}
          onChange={(text) => ({ kind: "search", text })}
          onSubmit={() => ({ kind: "find" })}
          sizing={FILL_WIDTH}
          style={{ backgroundColor: FIELD, cornerRadius: FIELD_RADIUS }}
        />
        {search.kind === "searching" && (
          <Label font={SMALL_FONT} color={SECONDARY}>
            Searching…
          </Label>
        )}
        {search.kind === "failed" && (
          <Lines
            text={`Could not search: ${search.error}`}
            width={this.lineWidth}
            font={SMALL_FONT}
            color={RED}
          />
        )}
        {search.kind === "found" &&
          (search.places.length === 0 ? (
            <Label font={SMALL_FONT} color={SECONDARY}>
              No place has that name
            </Label>
          ) : (
            <Scroll axis="horizontal" sizing={FILL_WIDTH}>
              <Row gap={SECTION_GAP}>
                {search.places.map((place, index) => (
                  <Button
                    padding={this.padding}
                    colors={STEP}
                    onTap={{ kind: "add", index }}
                  >
                    {place.region === ""
                      ? place.name
                      : `${place.name}, ${place.region}`}
                  </Button>
                ))}
              </Row>
            </Scroll>
          ))}
      </Column>
    );
  }

  private placeView(place: Place): View<Msg> {
    const status = this.weather.status(place.id);
    const forecast = forecastOf(status);
    const attribution = (
      <Label font={SMALL_FONT} color={SECONDARY} sizing={FILL_WIDTH}>
        {ATTRIBUTION}
      </Label>
    );
    const remove = (
      <Button
        padding={this.padding}
        colors={DANGER}
        onTap={{ kind: "remove", id: place.id }}
      >
        {`Remove ${place.name}`}
      </Button>
    );
    return (
      <Column gap={PLACE_GAP} sizing={FILL_WIDTH}>
        {status.kind === "failed" && (
          <Row
            gap={ROW_GAP}
            vertical="center"
            sizing={FILL_WIDTH}
            padding={Insets.all(FAILURE_PADDING)}
            style={{
              backgroundColor: FAILURE_BACKGROUND,
              cornerRadius: BOX_RADIUS,
            }}
          >
            <Lines
              text={`Could not get the weather: ${status.error}`}
              width={this.lineWidth - 2 * FAILURE_PADDING - TRY_AGAIN_WIDTH}
              font={ROW_FONT}
              color={RED}
            />
            <Button
              padding={this.padding}
              colors={STEP}
              onTap={{ kind: "retry" }}
            >
              Try Again
            </Button>
          </Row>
        )}
        {forecast === undefined ? (
          status.kind === "failed" ? (
            <Label font={ROW_FONT} color={SECONDARY}>
              {place.name}
            </Label>
          ) : (
            <Label font={ROW_FONT} color={SECONDARY}>
              {`Getting the weather in ${place.name}…`}
            </Label>
          )
        ) : (
          <Column gap={PLACE_GAP} sizing={FILL_WIDTH}>
            {this.card(place, forecast)}
            {this.hours(forecast.hours)}
            {this.days(forecast.days)}
            <Label font={SMALL_FONT} color={SECONDARY} sizing={FILL_WIDTH}>
              {`Updated ${this.localTime(forecast.current.time)}, ${place.name} time`}
            </Label>
          </Column>
        )}
        {this.width < PHONE_WIDTH ? (
          // A phone has no room for both in a row: the attribution
          // would be cut off.
          <Column gap={ROW_GAP} horizontal="start" sizing={FILL_WIDTH}>
            {attribution}
            {remove}
          </Column>
        ) : (
          <Row gap={ROW_GAP} vertical="center" sizing={FILL_WIDTH}>
            {attribution}
            {remove}
          </Row>
        )}
      </Column>
    );
  }

  private card(place: Place, forecast: Forecast): View<Msg> {
    const { current } = forecast;
    const today = forecast.days[0];
    const unit = this.unit;
    const sky =
      current.code >= FIRST_WET_CODE
        ? WET_SKY
        : current.isDay
          ? DAY_SKY
          : NIGHT_SKY;
    return (
      <Column
        gap={CARD_GAP}
        horizontal="center"
        sizing={FILL_WIDTH}
        padding={Insets.all(CARD_PADDING)}
        style={{ backgroundColor: sky, cornerRadius: CARD_RADIUS }}
      >
        <Label font={CARD_PLACE_FONT} color={ON_SKY}>
          {place.name}
        </Label>
        <Label font={SMALL_FONT} color={ON_SKY_SECONDARY}>
          {place.region}
        </Label>
        <Row gap={ROW_GAP} vertical="center">
          <Label font={CARD_GLYPH_FONT} color={ON_SKY}>
            {glyphOf(current.code, current.isDay)}
          </Label>
          <Label font={CARD_TEMPERATURE_FONT} color={ON_SKY}>
            {formatTemperature(current.temperature, unit)}
          </Label>
        </Row>
        <Label font={CARD_SKY_FONT} color={ON_SKY}>
          {describe(current.code)}
        </Label>
        {today !== undefined && (
          <Label font={ROW_FONT} color={ON_SKY}>
            {`H: ${formatTemperature(today.max, unit)}  L: ${formatTemperature(today.min, unit)}`}
          </Label>
        )}
        <Label font={SMALL_FONT} color={ON_SKY_SECONDARY}>
          {`Feels like ${formatTemperature(current.apparentTemperature, unit)} · Humidity ${current.humidity}% · Wind ${formatWind(current.windSpeed, unit)}`}
        </Label>
      </Column>
    );
  }

  /** A time of the place's day, 2026-12-31T19:15, as the user's clock
   * writes it. */
  private localTime(time: string): string {
    const hour = Number(time.slice(...HOUR_CHARACTERS));
    const minute = Number(time.slice(...MINUTE_CHARACTERS));
    return formatTime({ hour, minute }, this.region);
  }

  /** An hour of the place's day, as the user's clock writes it. */
  private hourLabel(time: string): string {
    const hour = Number(time.slice(...HOUR_CHARACTERS));
    return new Intl.DateTimeFormat(this.region.locale, {
      hour: "numeric",
      hourCycle: this.region.hour12 ? "h12" : "h23",
      timeZone: "UTC",
    }).format(Date.UTC(2000, 0, 1, hour));
  }

  private hours(hours: readonly Hour[]): View<Msg> {
    const unit = this.unit;
    return (
      <Column gap={SECTION_GAP} sizing={FILL_WIDTH}>
        <Label font={SECTION_FONT} color={SECONDARY} sizing={FILL_WIDTH}>
          NEXT HOURS
        </Label>
        <Scroll axis="horizontal" sizing={FILL_WIDTH}>
          <Row gap={HOUR_GAP}>
            {hours.slice(0, SHOWN_HOURS).map((hour, index) => (
              <Column
                gap={HOUR_GAP}
                horizontal="center"
                sizing={{ width: HOUR_WIDTH, height: "fit" }}
                padding={Insets.all(HOUR_PADDING)}
                style={{ backgroundColor: FIELD, cornerRadius: BOX_RADIUS }}
              >
                <Label font={SMALL_FONT} color={SECONDARY}>
                  {index === 0 ? "Now" : this.hourLabel(hour.time)}
                </Label>
                <Label font={HOUR_GLYPH_FONT} color={TEXT}>
                  {glyphOf(hour.code, hour.isDay)}
                </Label>
                <Label font={ROW_FONT} color={TEXT}>
                  {formatTemperature(hour.temperature, unit)}
                </Label>
                <Label font={SMALL_FONT} color={ACCENT}>
                  {chanceOf(hour.precipitationProbability)}
                </Label>
              </Column>
            ))}
          </Row>
        </Scroll>
      </Column>
    );
  }

  private dayLabel(day: Day, index: number): string {
    const date = parseDate(day.date);
    if (index === 0 || date === undefined) {
      return "Today";
    }
    return formatDay(date, this.region, { weekday: "short" });
  }

  private days(days: readonly Day[]): View<Msg> {
    const unit = this.unit;
    return (
      <Column gap={SECTION_GAP} sizing={FILL_WIDTH}>
        <Label font={SECTION_FONT} color={SECONDARY} sizing={FILL_WIDTH}>
          {`${days.length}-DAY FORECAST`}
        </Label>
        <Column
          gap={SEPARATOR_HEIGHT}
          sizing={FILL_WIDTH}
          style={{ backgroundColor: SEPARATOR, cornerRadius: BOX_RADIUS }}
        >
          {days.map((day, index) => (
            <Row
              gap={ROW_GAP}
              vertical="center"
              sizing={FILL_WIDTH}
              padding={Insets.all(DAY_PADDING)}
              style={{ backgroundColor: FIELD }}
            >
              <Label
                font={ROW_FONT}
                color={TEXT}
                sizing={{ width: DAY_WIDTH, height: "fit" }}
              >
                {this.dayLabel(day, index)}
              </Label>
              <Label font={DAY_GLYPH_FONT} color={TEXT}>
                {glyphOf(day.code)}
              </Label>
              <Label font={SMALL_FONT} color={ACCENT} sizing={FILL_WIDTH}>
                {chanceOf(day.precipitationProbability)}
              </Label>
              <Label font={ROW_FONT} color={SECONDARY}>
                {formatTemperature(day.min, unit)}
              </Label>
              <Label font={ROW_FONT} color={TEXT}>
                {formatTemperature(day.max, unit)}
              </Label>
            </Row>
          ))}
        </Column>
      </Column>
    );
  }
}

/** A chance of rain as a label shows it, or a space below
 * `SHOWN_CHANCE`, so that the rows keep their height. */
function chanceOf(probability: number | null): string {
  return probability !== null && probability >= SHOWN_CHANCE
    ? `${probability}%`
    : " ";
}
