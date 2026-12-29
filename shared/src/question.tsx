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

const TITLE_FONT: Font = { size: 17, weight: 600 };
const FIRST_FONT: Font = { size: 15, weight: 600 };
const DETAIL_FONT: Font = { size: 15 };
const FILL_WIDTH = { width: "fill", height: "fit" } as const;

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
      style={{ backgroundColor: rgba(0, 0, 0, 0.3) }}
    >
      <Widget
        widget={new Tap<Msg>(props.ignore, { padding: Insets.all(16) })}
        sizing={{ width: props.width, height: "fit" }}
        style={{ backgroundColor: WHITE, cornerRadius: 14 }}
      >
        <Column gap={14} sizing={FILL_WIDTH}>
          <Label
            font={TITLE_FONT}
            color={TEXT}
            alignment={HorizontalAlignment.CENTER}
            sizing={FILL_WIDTH}
          >
            {question.title}
          </Label>
          <Column gap={4} sizing={FILL_WIDTH} horizontal="start">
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
          <Row gap={8} vertical="center" sizing={FILL_WIDTH}>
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
