// A box that hears every press within it, before what is pressed does,
// and leaves the press to it: how an app tells where the last press was.

import {
  type Borrowed,
  type Constraints,
  type EventCx,
  Insets,
  type LayoutCx,
  type Size,
  Stack,
  WidgetMut,
  type WidgetPointer,
  type WidgetView,
} from "viewwire";

/**
 * Lays its children out as a stack that fills it and sends `onPress`
 * for each press within it, of any pointer, whatever is pressed. The
 * press goes on to what is pressed, as if the box were not there.
 */
export class Presses<Msg> implements WidgetView<Msg> {
  readonly stack = new Stack({
    padding: Insets.ZERO,
    horizontal: "start",
    vertical: "start",
  });

  constructor(public onPress: Msg) {}

  measure(cx: LayoutCx, constraints: Constraints): Size {
    return this.stack.measure(cx, constraints);
  }

  place(cx: LayoutCx, size: Size): void {
    this.stack.place(cx, size);
  }

  intercept(cx: EventCx<Msg>, event: WidgetPointer): boolean {
    if (event.phase === "down") {
      cx.send(this.onPress);
    }
    return false;
  }

  edit(borrowed: Borrowed<Presses<Msg>>): PressesMut<Msg> {
    return new PressesMut(borrowed);
  }

  makeWidget(): Presses<Msg> {
    return new Presses(this.onPress);
  }

  reconcileWidget(_previous: Presses<Msg>, widget: PressesMut<Msg>): void {
    widget.follow(this);
  }
}

/** A press box borrowed from its tree, to change it. */
export class PressesMut<Msg> extends WidgetMut<Presses<Msg>> {
  /** Takes what `view` sends. */
  follow(view: Presses<Msg>): void {
    this.state.onPress = view.onPress;
  }
}
