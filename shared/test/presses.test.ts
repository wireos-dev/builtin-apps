import { expect, test } from "bun:test";
import { type App, Column, Label, type View, element } from "viewwire";
import { Bench } from "viewwire/testing";
import { Presses } from "../src/presses.ts";
import { Tap } from "../src/tap.ts";

type Msg = "pressed" | "tapped";

class Watched implements App<Msg> {
  heard: Msg[] = [];

  update(message: Msg): void {
    this.heard.push(message);
  }

  view(): View<Msg> {
    const box = element<Msg>(new Tap<Msg>("tapped"), {
      sizing: { width: 100, height: 50 },
      children: [element(new Label("box"))],
    });
    const watched = element<Msg>(new Presses<Msg>("pressed"), {
      sizing: { width: 300, height: 200 },
      children: [box],
    });
    return element<Msg>(
      new Column({ horizontal: "start", vertical: "start" }),
      {
        children: [watched],
      },
    );
  }
}

test("a press within the box is heard and still reaches what is pressed", () => {
  const app = new Watched();
  const bench = new Bench(app);
  bench.tapText("box");
  expect(app.heard).toEqual(["pressed", "tapped"]);
  // Elsewhere in the box, where nothing takes the press.
  bench.tap(250, 150);
  expect(app.heard).toEqual(["pressed", "tapped", "pressed"]);
  // Outside it, nothing.
  bench.tap(500, 400);
  expect(app.heard).toEqual(["pressed", "tapped", "pressed"]);
});
