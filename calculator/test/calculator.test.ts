import { expect, test } from "bun:test";
import { Session } from "viewwire";
import { Bench } from "viewwire/testing";
import {
  Calculator,
  DIGIT_WIDTH,
  DISPLAY_FONT_SIZE,
  KEYS,
  READOUT_WIDTH,
  readoutFont,
} from "../src/calculator.ts";

/** The calculator on the display's real scene. Keys are pressed where
 * they are drawn, and the display hit-tests them. */
function calculator(): Bench {
  return new Bench(new Calculator());
}

/** What the readout shows: the first text drawn. */
function readout(bench: Bench): string | undefined {
  return bench.texts()[0];
}

test("pressing drawn keys calculates", () => {
  const bench = calculator();
  for (const key of ["7", "\u00d7", "6", "="]) {
    bench.tapText(key);
  }
  expect(readout(bench)).toBe("42");
});

test("every key is drawn after the readout", () => {
  expect(calculator().texts()).toEqual([
    "0",
    ...KEYS.map(([, label]) => label),
  ]);
});

test("wide zero key responds across its span", () => {
  const bench = calculator();
  bench.tapText("5");
  const [x, y, width, height] = bench.rectOf(".");
  // The zero key is two keys wide: its right half is left of the point.
  const [zeroX, , zeroWidth] = bench
    .draw()
    .find((one) => one.text === "0" && one.rect?.[1] === y)?.rect ?? [0, 0, 0];
  expect(zeroWidth).toBeGreaterThan(1.9 * width);
  bench.tap(zeroX + zeroWidth - 4, y + height / 2);
  bench.tap(zeroX + 4, y + height / 2);
  expect(readout(bench)).toBe("500");
  expect(x).toBeGreaterThan(zeroX + zeroWidth);
});

test("app and display agree after many presses", () => {
  const bench = calculator();
  const layers = bench.display.layerCount;
  for (let round = 0; round < 3; round += 1) {
    for (let digit = 1; digit <= 9; digit += 1) {
      bench.tapText(String(digit));
    }
    bench.tapText("C");
  }
  expect(readout(bench)).toBe("0");
  expect(bench.display.layerCount).toBe(layers);
});

test("an operator waiting for its operand stands out", () => {
  const bench = calculator();
  const color = () => bench.draw().find((one) => one.text === "+")?.color;
  const usual = color();
  bench.tapText("2");
  bench.tapText("+");
  bench.now += 1000;
  expect(color()).not.toEqual(usual);
  bench.tapText("3");
  bench.now += 1000;
  expect(color()).toEqual(usual);
});

test("shrinks long numbers", () => {
  expect(readoutFont("42").size).toBe(DISPLAY_FONT_SIZE);
  const long = readoutFont("-123456789");
  expect(long.size).toBeLessThan(DISPLAY_FONT_SIZE);
  expect(10 * DIGIT_WIDTH * long.size).toBeLessThanOrEqual(READOUT_WIDTH);
});

test("runs in a session", () => {
  const session = new Session(new Calculator());
  session.start();
  expect(session.takeMessage()?.length).toBeGreaterThan(0);
});
