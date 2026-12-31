// The question an app asks before an AI agent changes its data, drawn as
// a card over the app's screen: what is to be done, and Cancel beside
// the button that says yes. Its texts are broken into lines that fit the
// card, which is as tall as they make it, so that a long title is read
// whole and the buttons stay at the card's foot.

import {
  type Font,
  HorizontalAlignment,
  Insets,
  type View,
  hex,
  rgba,
} from "viewwire";
import { views } from "viewwire/jsx";
import type { Question } from "./confirm.ts";
import { breakLines } from "./lines.tsx";
import { STEP } from "./stepper.tsx";
import { Tap } from "./tap.ts";

const WHITE = hex(0xffffff);
const TEXT = hex(0x1c1c1e);
const SECONDARY = hex(0x8e8e93);
/** The button that says yes to a change, and to one that loses data. */
export const CONFIRM = {
  background: hex(0x007aff),
  pressedBackground: hex(0x0062cc),
  text: WHITE,
};
export const DESTRUCTIVE = {
  background: hex(0xff3b30),
  pressedBackground: hex(0xd70015),
  text: WHITE,
};

// A sheet of the apps', this one and the others they draw over their
// screen, as an alert of iOS's: its measures, in logical pixels, picked
// near iOS's and not measured.

/** The widest a sheet is, and its least space from each side of a
 * narrower screen. */
export const SHEET_WIDTH = 360;
export const SHEET_MARGIN = 12;
/** The dimming of the screen behind a sheet. */
export const SHEET_SCRIM = rgba(0, 0, 0, 0.3);
/** A sheet's corners, about those of iOS's alert. */
export const SHEET_RADIUS = 14;
/** The space inside a sheet, and between its parts. */
export const SHEET_PADDING = 16;
export const SHEET_GAP = 14;
/** The space between the buttons at a sheet's foot, and between the
 * lines of its details. */
export const SHEET_BUTTON_GAP = 8;
const DETAIL_GAP = 4;
/** The space between the lines of one text broken into several, as
 * Lines in lines.tsx has it. */
const LINE_GAP = 2;
/** The most lines the title and each detail take, the last of them cut
 * with an ellipsis. Picked, not measured: four lines, about 160
 * characters on a phone, hold an item's title of a sentence or two
 * whole, and bound the card's height however long the title is, up to
 * the 1024 characters that Calendar and Reminders take. */
export const MOST_TITLE_LINES = 2;
export const MOST_DETAIL_LINES = 4;
const ELLIPSIS = "\u2026";
/** A sheet's title: 17, the body text of iOS's Human Interface
 * Guidelines, semibold, as an alert's title. */
export const SHEET_TITLE_FONT: Font = { size: 17, weight: 600 };
/** The text of a sheet's fields that are typed in, 17, the body text of
 * iOS's Human Interface Guidelines; and of its smaller text, such as a
 * switch's words or a field of notes, 15, their subheadline. */
export const SHEET_FIELD_FONT: Font = { size: 17 };
export const SHEET_SMALL_FONT: Font = { size: 15 };
/** The first line of what a question is about, and its details: the
 * subheadline of iOS's Human Interface Guidelines, the first semibold. */
const FIRST_FONT: Font = { ...SHEET_SMALL_FONT, weight: 600 };
const DETAIL_FONT: Font = SHEET_SMALL_FONT;
const FILL_WIDTH = { width: "fill", height: "fit" } as const;

/** How wide a sheet is on a screen `width` wide: `widest`, or less on a
 * narrow screen, with `SHEET_MARGIN` at each side. */
export function sheetWidth(width: number, widest = SHEET_WIDTH): number {
  return Math.min(widest, width - 2 * SHEET_MARGIN);
}

/** `text` in lines that fit `width` in `font`, a line break of its own
 * starting a line, and at most `most` of them, the last ending with an
 * ellipsis when some were left out. */
export function questionLines(
  text: string,
  width: number,
  font: Font,
  most: number,
): string[] {
  const lines = text
    .split("\n")
    .flatMap((paragraph) => breakLines(paragraph, width, font.size));
  if (lines.length <= most) {
    return lines;
  }
  const kept = lines.slice(0, most);
  kept[most - 1] = `${kept[most - 1] ?? ""}${ELLIPSIS}`;
  return kept;
}

export interface QuestionSheetProps<Msg> {
  readonly question: Question;
  /** How wide the card is. */
  readonly width: number;
  readonly onAnswer: (yes: boolean) => Msg;
  /** What a tap beside the buttons sends: nothing, so that the question
   * is answered only by its buttons. */
  readonly ignore: Msg;
}

/** `question` on a card over a dim screen, which a tap on Cancel or on
 * the confirming button answers. */
export function QuestionSheet<Msg>(props: QuestionSheetProps<Msg>): View<Msg> {
  const { Button, Column, Label, Row, Widget } = views<Msg>();
  const { question } = props;
  /** How wide the texts may be: the card's width inside its padding. */
  const inner = props.width - 2 * SHEET_PADDING;
  return (
    <Widget
      widget={
        new Tap<Msg>(props.ignore, {
          horizontal: "center",
          vertical: "center",
        })
      }
      sizing={{ width: "fill", height: "fill" }}
      style={{ backgroundColor: SHEET_SCRIM }}
    >
      <Widget
        widget={
          new Tap<Msg>(props.ignore, { padding: Insets.all(SHEET_PADDING) })
        }
        sizing={{ width: props.width, height: "fit" }}
        style={{ backgroundColor: WHITE, cornerRadius: SHEET_RADIUS }}
      >
        <Column gap={SHEET_GAP} sizing={FILL_WIDTH}>
          <Column gap={LINE_GAP} sizing={FILL_WIDTH}>
            {questionLines(
              question.title,
              inner,
              SHEET_TITLE_FONT,
              MOST_TITLE_LINES,
            ).map((line) => (
              <Label
                font={SHEET_TITLE_FONT}
                color={TEXT}
                alignment={HorizontalAlignment.CENTER}
                sizing={FILL_WIDTH}
              >
                {line}
              </Label>
            ))}
          </Column>
          <Column gap={DETAIL_GAP} sizing={FILL_WIDTH} horizontal="start">
            {question.details.map((detail, index) => {
              const font = index === 0 ? FIRST_FONT : DETAIL_FONT;
              return (
                <Column gap={LINE_GAP} sizing={FILL_WIDTH} horizontal="start">
                  {questionLines(detail, inner, font, MOST_DETAIL_LINES).map(
                    (line) => (
                      <Label
                        font={font}
                        color={index === 0 ? TEXT : SECONDARY}
                        sizing={FILL_WIDTH}
                      >
                        {line}
                      </Label>
                    ),
                  )}
                </Column>
              );
            })}
          </Column>
          <Row gap={SHEET_BUTTON_GAP} vertical="center" sizing={FILL_WIDTH}>
            <Button
              colors={STEP}
              onTap={props.onAnswer(false)}
              sizing={FILL_WIDTH}
            >
              Cancel
            </Button>
            <Button
              colors={question.destructive ? DESTRUCTIVE : CONFIRM}
              onTap={props.onAnswer(true)}
              sizing={FILL_WIDTH}
            >
              {question.confirm}
            </Button>
          </Row>
        </Column>
      </Widget>
    </Widget>
  );
}
