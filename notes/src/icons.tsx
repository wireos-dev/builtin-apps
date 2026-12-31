// The toolbar's checklist button, drawn as Apple Notes' is, as its SF
// Symbol `checkmark.circle`: a ring with a check in it, as an item of a
// checklist looks checked, so that the button matches the items it
// makes. It is drawn with views rather than a glyph, which each font
// draws differently and an emoji font in color.

import {
  BUTTON_CORNER_RADIUS,
  type ButtonStyle,
  type Color,
  TRANSPARENT,
  type View,
  radialGradient,
} from "viewwire";
import { views } from "viewwire/jsx";
import { Tap } from "../../shared/src/tap.ts";

// The measures here are in logical pixels, picked to match the text of
// the toolbar's other buttons, 16 high: nothing was measured.

/** How wide and tall the icon is, a little taller than a capital of the
 * buttons' text, as an SF Symbol is drawn beside text. */
export const ICON_SIZE = 18;
/** How thick the ring and the check are, near an SF Symbol's of the
 * regular weight at this size. */
const STROKE = 1.5;
/** How far the inside of the ring fades from clear to its color, so
 * that its inner edge is smoothed as its outer edge, which the corners
 * clip, is. */
const SMOOTHING = 0.75;
/** The check's three points, as fractions of the icon: the end of its
 * short arm, its corner, and the end of its long arm, as
 * `checkmark.circle` draws them. */
const CHECK: readonly (readonly [x: number, y: number])[] = [
  [0.3, 0.52],
  [0.44, 0.66],
  [0.7, 0.36],
];
/** How wide the button is: the icon and, at either side, 16, the side
 * padding of ViewWire's `Button` that the toolbar's other buttons have. */
export const ICON_BUTTON_WIDTH = ICON_SIZE + 2 * 16;

/** The ring with a check in it, in `color`. */
export function ChecklistIcon<Msg>(props: {
  readonly color: Color;
}): View<Msg> {
  const { Stack } = views<Msg>();
  const radius = ICON_SIZE / 2;
  const inner = (radius - STROKE) / radius;
  const smoothing = SMOOTHING / radius;
  const ring = radialGradient(
    [0.5, 0.5],
    [0.5, 0.5],
    [0, TRANSPARENT],
    [inner - smoothing, TRANSPARENT],
    [inner, props.color],
    [1, props.color],
  );
  const arms = CHECK.slice(1).map((end, index) => {
    const start = CHECK[index] ?? end;
    const [x0, y0] = [start[0] * ICON_SIZE, start[1] * ICON_SIZE];
    const [x1, y1] = [end[0] * ICON_SIZE, end[1] * ICON_SIZE];
    // Each arm runs past its ends by half its thickness, so that the
    // two meet in a round corner.
    const length = Math.hypot(x1 - x0, y1 - y0) + STROKE;
    const angle = (Math.atan2(y1 - y0, x1 - x0) * 180) / Math.PI;
    const [cx, cy] = [(x0 + x1) / 2, (y0 + y1) / 2];
    return (
      <Stack
        sizing={{ width: length, height: STROKE }}
        style={{
          backgroundColor: props.color,
          cornerRadius: STROKE / 2,
          pointerTransparent: true,
          transform: {
            translate: [cx - length / 2, cy - STROKE / 2, 0],
            rotateZ: angle,
          },
        }}
      />
    );
  });
  return (
    <Stack
      sizing={{ width: ICON_SIZE, height: ICON_SIZE }}
      horizontal="start"
      vertical="start"
      style={{
        backgroundGradient: ring,
        cornerRadius: radius,
        pointerTransparent: true,
      }}
    >
      {arms}
    </Stack>
  );
}

/** A button that shows the checklist icon in the text color of
 * `colors`, and its background and pressed background, and sends
 * `onTap`. `height` is that of the toolbar's row. */
export function ChecklistButton<Msg>(props: {
  readonly colors: ButtonStyle;
  readonly onTap: Msg;
  readonly height: number | "fill";
}): View<Msg> {
  const { Widget } = views<Msg>();
  const tap = new Tap<Msg>(props.onTap, {
    horizontal: "center",
    vertical: "center",
    pressed: props.colors.pressedBackground,
  });
  return (
    <Widget
      widget={tap}
      sizing={{ width: ICON_BUTTON_WIDTH, height: props.height }}
      style={{
        backgroundColor: props.colors.background,
        cornerRadius: BUTTON_CORNER_RADIUS,
      }}
    >
      <ChecklistIcon color={props.colors.text} />
    </Widget>
  );
}
