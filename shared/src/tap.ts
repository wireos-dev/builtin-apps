// A box that can be tapped, whatever it holds: a day in a month, an
// event, a row of a list.

import {
  Align,
  type Borrowed,
  type Constraints,
  type EventCx,
  Insets,
  type LayoutCx,
  Press,
  type Response,
  type Size,
  Stack,
  WidgetMut,
  type WidgetPointer,
  type WidgetView,
} from "viewwire";

/** How a tap box lays out what it holds, as a stack does. */
export interface TapOptions {
  readonly padding?: Insets;
  readonly horizontal?: Align;
  readonly vertical?: Align;
}

/**
 * Lays its children out as a stack does and sends `onTap` when tapped:
 * pressed with one pointer and released over it. A child that takes the
 * press, such as a button, keeps it.
 */
export class Tap<Msg> implements WidgetView<Msg> {
  stack: Stack;
  onTap: Msg;
  private readonly press = new Press();

  constructor(onTap: Msg, options: TapOptions = {}) {
    this.onTap = onTap;
    this.stack = new Stack({
      padding: options.padding ?? Insets.ZERO,
      horizontal: options.horizontal ?? "start",
      vertical: options.vertical ?? "start",
    });
  }

  measure(cx: LayoutCx, constraints: Constraints): Size {
    return this.stack.measure(cx, constraints);
  }

  place(cx: LayoutCx, size: Size): void {
    this.stack.place(cx, size);
  }

  pointer(cx: EventCx<Msg>, event: WidgetPointer): Response {
    const change = this.press.pointer(event);
    if (change?.kind === "pressed") {
      return "capture";
    }
    if (change?.kind === "released" && change.tapped) {
      cx.send(this.onTap);
    }
    return change || this.press.isPressed ? "handled" : "ignored";
  }

  edit(borrowed: Borrowed<Tap<Msg>>): TapMut<Msg> {
    return new TapMut(borrowed);
  }

  makeWidget(): Tap<Msg> {
    const { padding, horizontal, vertical } = this.stack;
    return new Tap(this.onTap, { padding, horizontal, vertical });
  }

  reconcileWidget(_previous: Tap<Msg>, widget: TapMut<Msg>): void {
    widget.follow(this);
  }
}

/** A tap box borrowed from its tree, to change it. */
export class TapMut<Msg> extends WidgetMut<Tap<Msg>> {
  /** Takes what `view` sends and how it lays out. */
  follow(view: Tap<Msg>): void {
    this.state.onTap = view.onTap;
    const [now, next] = [this.widget.stack, view.stack];
    if (
      !Insets.same(now.padding, next.padding) ||
      now.horizontal !== next.horizontal ||
      now.vertical !== next.vertical
    ) {
      this.state.stack = next;
      this.requestLayout();
    }
  }
}
