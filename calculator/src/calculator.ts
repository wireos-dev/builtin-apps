// A calculator app, written as a view of its state. All of its logic and
// layout runs in the app; the display only draws layers and reports
// presses.

import {
  type App,
  Button,
  type ButtonStyle,
  Cell,
  Column,
  type Font,
  Grid,
  HorizontalAlignment,
  Insets,
  Label,
  Sizing,
  Stack,
  type View,
  element,
  hex,
} from "viewwire";
import { Engine, type Key, type Operator } from "./engine.ts";

// The measures here are in logical pixels, picked to look like a pocket
// calculator and iOS's Calculator, whose round keys these are; nothing
// was measured for them.

/** The space around the screen and the keys, inside the body. */
const PADDING = 20;
const BODY_CORNER_RADIUS = 28;
const SCREEN_CORNER_RADIUS = 14;
/** A key's side: larger than Apple's least tap target of 44 points, near
 * iOS's Calculator's keys on a phone. */
const KEY_SIZE = 72;
const KEY_GAP = 12;
const SCREEN_HEIGHT = 100;
/** The space between the screen and the keys. */
const SCREEN_GAP = 16;
/** The space between the readout and the screen's sides. */
const SCREEN_INSET = 16;
/** The keys' grid: % ÷ × − + in the last column, and the digits. */
const COLUMNS = 4;
const ROWS = 5;
export const GRID_WIDTH = KEY_SIZE * COLUMNS + KEY_GAP * (COLUMNS - 1);
const GRID_HEIGHT = KEY_SIZE * ROWS + KEY_GAP * (ROWS - 1);
/** The size of a key's text and of the readout's, at its largest: picked
 * near iOS's Calculator on a phone. */
const KEY_FONT_SIZE = 28;
export const DISPLAY_FONT_SIZE = 56;
/** Width of a digit as a fraction of the font size. The display's font is
 * unknown, so this is a generous estimate used to shrink long numbers:
 * picked above the 0.556 em of Helvetica's and Arial's digits. */
export const DIGIT_WIDTH = 0.62;
const DISPLAY_COLOR = 0xf5f7fa;
/** What is left of the screen's width for the readout. */
export const READOUT_WIDTH = GRID_WIDTH - 2 * SCREEN_INSET;

const KEY_FONT: Font = {
  family: "sans-serif",
  size: KEY_FONT_SIZE,
  weight: 500,
};

/** The readout font, shrunk so that `text` fits in the screen. */
export function readoutFont(
  text: string,
): Required<Pick<Font, "family" | "size" | "weight">> {
  const estimated = [...text].length * DIGIT_WIDTH * DISPLAY_FONT_SIZE;
  const size =
    estimated > READOUT_WIDTH
      ? Math.floor((DISPLAY_FONT_SIZE * READOUT_WIDTH) / estimated)
      : DISPLAY_FONT_SIZE;
  return { family: "sans-serif", size, weight: 300 };
}

const digit = (value: number): Key => ({ kind: "digit", digit: value });
const operator = (value: Operator): Key => ({
  kind: "operator",
  operator: value,
});

/** Every key with its label and place on the grid. */
export const KEYS: readonly (readonly [Key, string, Cell])[] = [
  [{ kind: "clear" }, "C", Cell.at(0, 0)],
  [{ kind: "negate" }, "\u00b1", Cell.at(0, 1)],
  [{ kind: "percent" }, "%", Cell.at(0, 2)],
  [operator("divide"), "\u00f7", Cell.at(0, 3)],
  [digit(7), "7", Cell.at(1, 0)],
  [digit(8), "8", Cell.at(1, 1)],
  [digit(9), "9", Cell.at(1, 2)],
  [operator("multiply"), "\u00d7", Cell.at(1, 3)],
  [digit(4), "4", Cell.at(2, 0)],
  [digit(5), "5", Cell.at(2, 1)],
  [digit(6), "6", Cell.at(2, 2)],
  [operator("subtract"), "\u2212", Cell.at(2, 3)],
  [digit(1), "1", Cell.at(3, 0)],
  [digit(2), "2", Cell.at(3, 1)],
  [digit(3), "3", Cell.at(3, 2)],
  [operator("add"), "+", Cell.at(3, 3)],
  [digit(0), "0", Cell.span(Cell.at(4, 0), 1, 2)],
  [{ kind: "point" }, ".", Cell.at(4, 2)],
  [{ kind: "equals" }, "=", Cell.at(4, 3)],
];

const ACCENT = 0x269e94;

const DIGIT_STYLE: ButtonStyle = {
  background: hex(0x2a3140),
  pressedBackground: hex(0x465066),
  text: hex(0xe8ecf3),
};

const FUNCTION_STYLE: ButtonStyle = {
  background: hex(0x5a6378),
  pressedBackground: hex(0x7a849b),
  text: hex(0xf5f7fa),
};

const OPERATOR_STYLE: ButtonStyle = {
  background: hex(ACCENT),
  pressedBackground: hex(0x4cc2b8),
  text: hex(0xffffff),
};

/** An operator waiting for its right operand. */
const SELECTED_OPERATOR_STYLE: ButtonStyle = {
  background: hex(0xf5f7fa),
  pressedBackground: hex(0xccd1d9),
  text: hex(ACCENT),
};

/** The style of a key; an operator waiting for its right operand stands
 * out. */
function styleFor(key: Key, selected: Operator | undefined): ButtonStyle {
  switch (key.kind) {
    case "digit":
    case "point":
      return DIGIT_STYLE;
    case "clear":
    case "negate":
    case "percent":
      return FUNCTION_STYLE;
    case "operator":
      return key.operator === selected
        ? SELECTED_OPERATOR_STYLE
        : OPERATOR_STYLE;
    case "equals":
      return OPERATOR_STYLE;
  }
}

export class Calculator implements App<Key> {
  private readonly engine = new Engine();

  update(key: Key): void {
    this.engine.press(key);
  }

  view(): View<Key> {
    const text = this.engine.readout;
    const readout = element(
      new Label(text, {
        font: readoutFont(text),
        alignment: HorizontalAlignment.RIGHT,
        color: hex(DISPLAY_COLOR),
      }),
      { sizing: Sizing.FILL },
    );
    const screen = element(
      new Stack({ padding: Insets.symmetric(SCREEN_INSET, 0) }),
      {
        sizing: Sizing.fixed(GRID_WIDTH, SCREEN_HEIGHT),
        style: {
          backgroundColor: hex(0x0b0e13),
          cornerRadius: SCREEN_CORNER_RADIUS,
        },
        children: readout,
      },
    );

    const selected = this.engine.selectedOperator;
    const keys = KEYS.map(([key, label, cell]): View<Key> =>
      Cell.with(
        cell,
        element(
          new Button(label, styleFor(key, selected), {
            font: KEY_FONT,
            onTap: key,
          }),
          {
            sizing: Sizing.FILL,
            // Round keys, and a pill-shaped wide one.
            style: { cornerRadius: KEY_SIZE / 2 },
          },
        ),
      ),
    );
    const grid: View<Key> = element(new Grid(ROWS, COLUMNS, KEY_GAP), {
      sizing: Sizing.fixed(GRID_WIDTH, GRID_HEIGHT),
      children: keys,
    });

    const body: View<Key> = element(
      new Column({ gap: SCREEN_GAP, padding: Insets.all(PADDING) }),
      {
        style: {
          backgroundColor: hex(0x1a1f29),
          cornerRadius: BODY_CORNER_RADIUS,
        },
        children: [screen, grid],
      },
    );
    return element(new Stack(), {
      style: { backgroundColor: hex(0x0e1116) },
      children: body,
    });
  }
}
