// Text of more than one line: a label is one line, and text longer than
// its width is cut off, so text that may not fit a phone is broken into
// lines at its spaces, each a label of its own.

import { type Color, type Font, type View } from "viewwire";
import { views } from "viewwire/jsx";

/** About how wide a character of Latin text is in the display's
 * sans-serif font, as a share of the font's size: 0.45 measured on the
 * web display (Clock's notice, 98 characters at 12, is 530 wide),
 * rounded up so that a line is rather short than cut off. */
export const AVERAGE_ADVANCE = 0.5;

/** The default font's size, as ViewWire's DEFAULT_FONT has it. */
const DEFAULT_SIZE = 16;
/** The space between two lines, in logical pixels: picked, as Clock's
 * and Weather's rows have between theirs. */
const LINE_GAP = 2;

/** `text` broken at its spaces into as few lines as fit `width` in a
 * font of `size`, as far as AVERAGE_ADVANCE tells, and those as even as
 * they can be, so that the last is not one word alone; a word longer
 * than a line is a line of its own. */
export function breakLines(
  text: string,
  width: number,
  size = DEFAULT_SIZE,
): string[] {
  const most = Math.max(1, Math.floor(width / (size * AVERAGE_ADVANCE)));
  const fewest = fill(text, most).length;
  // The shortest lines that still need no more of them.
  let shortest = most;
  while (shortest > 1 && fill(text, shortest - 1).length === fewest) {
    shortest -= 1;
  }
  return fill(text, shortest);
}

/** `text` broken at its spaces into lines of at most `most` characters,
 * each as full as it can be. */
function fill(text: string, most: number): string[] {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(" ")) {
    if (line === "") {
      line = word;
    } else if (line.length + 1 + word.length <= most) {
      line = `${line} ${word}`;
    } else {
      lines.push(line);
      line = word;
    }
  }
  lines.push(line);
  return lines;
}

export interface LinesProps {
  readonly text: string;
  /** How wide the lines may be. */
  readonly width: number;
  readonly font: Font;
  readonly color: Color;
}

/** `text` in as many lines as it needs to fit `width`, at the left. */
export function Lines<Msg>(props: LinesProps): View<Msg> {
  const { Column, Label } = views<Msg>();
  const sizing = { width: "fill", height: "fit" } as const;
  return (
    <Column gap={LINE_GAP} horizontal="start" sizing={sizing}>
      {breakLines(props.text, props.width, props.font.size).map((line) => (
        <Label font={props.font} color={props.color} sizing={sizing}>
          {line}
        </Label>
      ))}
    </Column>
  );
}
