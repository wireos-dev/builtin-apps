import { expect, test } from "bun:test";
import { type App, Column, Insets, Label, type View, element } from "viewwire";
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
