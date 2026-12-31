import { expect, test } from "bun:test";
import {
  type App,
  type Color,
  Column,
  Insets,
  Label,
  type View,
  element,
  hex,
} from "viewwire";
import { Bench } from "viewwire/testing";
import { Tap } from "../src/tap.ts";

class Counter implements App<"tap"> {
  taps = 0;

  update(): void {
    this.taps += 1;
  }

  view(): View<"tap"> {
    // The root fills the viewport, and the box is in its corner.
    const box = element<"tap">(new Tap<"tap">("tap"), {
      sizing: { width: 200, height: 100 },
      children: [element(new Label(`tapped ${this.taps}`))],
    });
    return element<"tap">(
      new Column({ horizontal: "start", vertical: "start" }),
      { children: [box] },
    );
  }
}

test("tapping anywhere in the box sends its message", () => {
  const bench = new Bench(new Counter());
  bench.tap(150, 80);
  bench.tapText("tapped 1");
  expect(bench.texts()).toEqual(["tapped 2"]);
  // Outside it nothing happens.
  bench.tap(300, 300);
  expect(bench.texts()).toEqual(["tapped 2"]);
});

class Padded implements App<"grow"> {
  padding = 0;

  update(): void {
    this.padding += 40;
  }

  view(): View<"grow"> {
    const box = element<"grow">(
      new Tap<"grow">("grow", {
        padding: Insets.all(this.padding),
      }),
      {
        sizing: { width: 300, height: 200 },
        children: [element(new Label("inside"))],
      },
    );
    return element<"grow">(
      new Column({ horizontal: "start", vertical: "start" }),
      { children: [box] },
    );
  }
}

test("a tap box lays its children out again when its padding changes", () => {
  const bench = new Bench(new Padded());
  const [x, y] = bench.rectOf("inside");
  bench.tapText("inside");
  const [movedX, movedY] = bench.rectOf("inside");
  expect(movedX - x).toBeCloseTo(40);
  expect(movedY - y).toBeCloseTo(40);
});

const WHITE = hex(0xffffff);
const GRAY = hex(0x808080);
const BLACK = hex(0x000000);

/** A box with a white background that grays while held, or blackens
 * once tapped. */
class Pressable implements App<"tap"> {
  pressed: Color = GRAY;

  update(): void {
    this.pressed = BLACK;
  }

  view(): View<"tap"> {
    const box = element<"tap">(
      new Tap<"tap">("tap", { pressed: this.pressed }),
      {
        sizing: { width: 200, height: 100 },
        style: { backgroundColor: WHITE },
      },
    );
    return element<"tap">(
      new Column({ horizontal: "start", vertical: "start" }),
      { children: [box] },
    );
  }
}

/** The color of the box's fill at the bench's time, long after the
 * look's short fade. */
function boxFill(bench: Bench): readonly number[] | undefined {
  bench.now += 1000;
  return bench.draw().find((one) => one.kind === "fill")?.color;
}

test("a tap box shows its pressed background while held", () => {
  const bench = new Bench(new Pressable());
  expect(boxFill(bench)).toEqual([1, 1, 1, 1]);
  bench.pointer("down", 50, 50);
  const [gray] = boxFill(bench) ?? [];
  expect(gray).toBeCloseTo(0x80 / 255, 6);
  bench.pointer("up", 50, 50);
  expect(boxFill(bench)).toEqual([1, 1, 1, 1]);
  // A new pressed background is the one shown.
  bench.pointer("down", 50, 50);
  expect(boxFill(bench)).toEqual([0, 0, 0, 1]);
});
