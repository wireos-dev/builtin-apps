import { expect, test } from "bun:test";
import { AVERAGE_ADVANCE, breakLines } from "../src/lines.tsx";

// Ten characters to a line at a size of 12.
const TEN = 10 * 12 * AVERAGE_ADVANCE;

test("text is broken at its spaces into lines that fit", () => {
  expect(breakLines("Alarms ring only while open", TEN, 12)).toEqual([
    "Alarms",
    "ring only",
    "while open",
  ]);
});

test("the lines are even, rather than the last a word alone", () => {
  expect(breakLines("one two three four five six", 2 * TEN, 12)).toEqual([
    "one two three",
    "four five six",
  ]);
});

test("text that fits is one line, and a long word a line of its own", () => {
  expect(breakLines("Fits here", TEN, 12)).toEqual(["Fits here"]);
  expect(breakLines("a verylongwordindeed b", TEN, 12)).toEqual([
    "a",
    "verylongwordindeed",
    "b",
  ]);
});
