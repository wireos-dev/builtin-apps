import { expect, test } from "bun:test";
import type { App, View } from "viewwire";
import { Bench } from "viewwire/testing";
import type { Question } from "../src/confirm.ts";
import {
  MOST_DETAIL_LINES,
  MOST_TITLE_LINES,
  QuestionSheet,
  sheetWidth,
} from "../src/question.tsx";

type Msg = "yes" | "no" | "ignore";

/** The question alone, over a screen of its own. */
class Asking implements App<Msg> {
  answers: Msg[] = [];
  private width = 0;

  constructor(private readonly question: Question) {}

  viewportChanged([width]: readonly [number, number]): void {
    this.width = width;
  }

  update(message: Msg): void {
    this.answers.push(message);
  }

  view(): View<Msg> {
    return QuestionSheet<Msg>({
      question: this.question,
      width: sheetWidth(this.width),
      onAnswer: (yes) => (yes ? "yes" : "no"),
      ignore: "ignore",
    });
  }
}

const LONG =
  "Lunch with Amy and the whole design team at the new Italian place by the river, to plan the launch of the next quarter";

/** The texts drawn that are part of `text`, in order. */
function partsOf(bench: Bench, text: string): string[] {
  return bench.texts().filter((one) => one !== "" && text.includes(one));
}

test("a long detail is broken into lines inside the card, and the buttons stay under them", () => {
  const app = new Asking({
    title: "Add this event?",
    details: [LONG, "Fri, Jan 1, 12:00"],
    confirm: "Add",
    destructive: false,
  });
  const bench = new Bench(app);
  bench.sync();
  const lines = partsOf(bench, LONG);
  expect(lines.length).toBeGreaterThan(1);
  expect(lines.join(" ")).toBe(LONG);
  const [cardX, , cardWidth] = bench.rectOf("Add this event?");
  let bottom = 0;
  for (const line of lines) {
    const [x, y, width, height] = bench.rectOf(line);
    expect(x).toBeGreaterThanOrEqual(cardX);
    expect(x + width).toBeLessThanOrEqual(cardX + cardWidth);
    bottom = Math.max(bottom, y + height);
  }
  const [, dayY] = bench.rectOf("Fri, Jan 1, 12:00");
  expect(dayY).toBeGreaterThanOrEqual(bottom);
  const [, addY] = bench.rectOf("Add");
  expect(addY).toBeGreaterThan(dayY);
  bench.tapText("Add");
  expect(app.answers).toEqual(["yes"]);
});

test("a title and a detail too long for the card are cut with an ellipsis", () => {
  const words = Array.from({ length: 200 }, (_, index) => `word${index}`);
  const app = new Asking({
    title: words.join(" "),
    details: [words.join(" "), "line one\nline two"],
    confirm: "Save",
    destructive: false,
  });
  const bench = new Bench(app);
  bench.sync();
  const texts = bench.texts();
  const cut = texts.filter((text) => text.endsWith("\u2026"));
  expect(cut.length).toBe(2);
  const drawnWords = texts.filter((text) => text.startsWith("word"));
  expect(drawnWords.length).toBe(MOST_TITLE_LINES + MOST_DETAIL_LINES);
  // A line break in a detail starts a line.
  expect(texts).toContain("line one");
  expect(texts).toContain("line two");
  bench.tapText("Cancel");
  expect(app.answers).toEqual(["no"]);
});
