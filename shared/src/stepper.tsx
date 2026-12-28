// A value that buttons on either side step back and forth: how a day or
// a time of day is picked.

import { type Font, HorizontalAlignment, type View, hex } from "viewwire";
import { views } from "viewwire/jsx";

export const STEP = {
  background: hex(0xf2f2f7),
  pressedBackground: hex(0xdcdce2),
  text: hex(0x007aff),
};

const VALUE_FONT: Font = { size: 15 };

export interface StepperProps<Msg> {
  /** The value as it is shown. */
  readonly text: string;
  readonly onPrevious: Msg;
  readonly onNext: Msg;
  /** How wide the value is, so that the buttons stay put as it changes. */
  readonly width?: number;
}

/** `‹ value ›`: a tap on an arrow sends its message. */
export function Stepper<Msg>(props: StepperProps<Msg>): View<Msg> {
  const { Button, Label, Row } = views<Msg>();
  return (
    <Row gap={6} vertical="center">
      <Button colors={STEP} onTap={props.onPrevious}>
        ‹
      </Button>
      <Label
        font={VALUE_FONT}
        alignment={HorizontalAlignment.CENTER}
        color={hex(0x1c1c1e)}
        sizing={{ width: props.width ?? 120, height: "fit" }}
      >
        {props.text}
      </Label>
      <Button colors={STEP} onTap={props.onNext}>
        ›
      </Button>
    </Row>
  );
}
