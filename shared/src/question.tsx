// The question an app asks before an AI agent changes its data, drawn as
// a card over the app's screen: what is to be done, and Cancel beside
// the button that says yes.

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
/** A sheet's title: 17, the body text of iOS's Human Interface
 * Guidelines, semibold, as an alert's title. */
export const SHEET_TITLE_FONT: Font = { size: 17, weight: 600 };
const FIRST_FONT: Font = { size: 15, weight: 600 };
const DETAIL_FONT: Font = { size: 15 };
const FILL_WIDTH = { width: "fill", height: "fit" } as const;

/** How wide a sheet is on a screen `width` wide: `widest`, or less on a
 * narrow screen, with `SHEET_MARGIN` at each side. */
export function sheetWidth(width: number, widest = SHEET_WIDTH): number {
  return Math.min(widest, width - 2 * SHEET_MARGIN);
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
          <Label
            font={SHEET_TITLE_FONT}
            color={TEXT}
            alignment={HorizontalAlignment.CENTER}
            sizing={FILL_WIDTH}
          >
            {question.title}
          </Label>
          <Column gap={DETAIL_GAP} sizing={FILL_WIDTH} horizontal="start">
            {question.details.map((line, index) => (
              <Label
                font={index === 0 ? FIRST_FONT : DETAIL_FONT}
                color={index === 0 ? TEXT : SECONDARY}
                sizing={FILL_WIDTH}
              >
                {line}
              </Label>
            ))}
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
