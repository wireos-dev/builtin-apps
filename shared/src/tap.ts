// A box that can be tapped, whatever it holds: a day in a month, an
// event, a row of a list.

import {
  Align,
  type Borrowed,
  type Color,
  type Constraints,
  type EventCx,
  Insets,
  type LayerId,
  type LayoutCx,
  Look,
  Press,
  type Response,
  type SceneProxy,
  type Size,
  Stack,
  type Transition,
  WidgetMut,
  type WidgetPointer,
  type WidgetView,
  easing,
} from "viewwire";

/** How fast the pressed background comes and goes: as ViewWire's
 * `Button` does, quick on the press so that it feels immediate and
 * slower on the release. */
const PRESS: Transition = { durationMs: 50, easing: easing.EASE_OUT };
const RELEASE: Transition = { durationMs: 250, easing: easing.EASE_OUT };

/** How a tap box lays out what it holds, as a stack does. */
export interface TapOptions {
  readonly padding?: Insets;
  readonly horizontal?: Align;
  readonly vertical?: Align;
  /** The background while the box is held down, as a button's, which
   * the display shows by itself; none if left out. */
  readonly pressed?: Color;
}

/** Whether two colors, either of them perhaps none, are the same. */
function sameColor(a: Color | undefined, b: Color | undefined): boolean {
  return (
    a === b ||
    (a !== undefined &&
      b !== undefined &&
      a.red === b.red &&
      a.green === b.green &&
      a.blue === b.blue &&
      a.alpha === b.alpha)
  );
}

/** Gives `layer` the pressed background `pressed`, or takes it away. */
function setPressedLook(
  ui: SceneProxy,
  layer: LayerId,
  pressed: Color | undefined,
): void {
  const look =
    pressed && new Look({ backgroundColor: pressed }, PRESS, RELEASE);
  ui.setLooks(layer, undefined, look);
}

/**
 * Lays its children out as a stack does and sends `onTap` when tapped:
 * pressed with one pointer and released over it. A child that takes the
 * press, such as a button, keeps it.
 */
export class Tap<Msg> implements WidgetView<Msg> {
  stack: Stack;
  onTap: Msg;
  pressed: Color | undefined;
  private readonly press = new Press();

  constructor(onTap: Msg, options: TapOptions = {}) {
    this.onTap = onTap;
    this.pressed = options.pressed;
    this.stack = new Stack({
      padding: options.padding ?? Insets.ZERO,
      horizontal: options.horizontal ?? "start",
      vertical: options.vertical ?? "start",
    });
  }

  mount(ui: SceneProxy, layer: LayerId): void {
    if (this.pressed !== undefined) {
      setPressedLook(ui, layer, this.pressed);
    }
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
    const { pressed } = this;
    return new Tap(this.onTap, { padding, horizontal, vertical, pressed });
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
    const [was, pressed] = [this.widget.pressed, view.pressed];
    if (!sameColor(was, pressed)) {
      this.state.pressed = pressed;
      setPressedLook(this.ui, this.layer, pressed);
    }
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
