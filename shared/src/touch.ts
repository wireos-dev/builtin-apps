// What a button needs on a phone, where it is tapped with a finger.

import { Insets } from "viewwire";

/** A screen narrower than this, in logical pixels, is a phone's held
 * upright: the widest iPhone, a Pro Max, is 440 points wide, and Android
 * counts a screen as a tablet's from 600 dp. 500, between the two, is
 * the launcher app's PHONE_WIDTH in WireOS's apps/launcher/src/layout.ts. */
export const PHONE_WIDTH = 500;

/** A button's padding on a phone: 12 above and below a line of the
 * default font, about 20 high on the web display, makes it 44 high, the
 * least touch target of Apple's Human Interface Guidelines. The sides
 * keep the button's default of 16. */
export const TOUCH_PADDING = Insets.symmetric(16, 12);

/** The padding of a button on a screen `width` wide: `TOUCH_PADDING` on
 * a phone, and the button's own default, left out, elsewhere. */
export function buttonPadding(width: number): Insets | undefined {
  return width < PHONE_WIDTH ? TOUCH_PADDING : undefined;
}

/** The padding of a stepper's arrow on a phone: an arrow is about 8
 * wide, so 20 at each side makes the button at least 44 wide too. */
export const ARROW_TOUCH_PADDING = Insets.symmetric(20, 12);
