import { expect, test } from "bun:test";
import {
  RESULT_BUDGET,
  SHOWN_NOTES,
  fitted,
  shownNotes,
} from "../src/results.ts";

test("notes are cut, and say how long they were", () => {
  expect(shownNotes("short")).toEqual({ notes: "short" });
  const long = "x".repeat(SHOWN_NOTES + 5);
  expect(shownNotes(long)).toEqual({
    notes: "x".repeat(SHOWN_NOTES),
    notesLength: SHOWN_NOTES + 5,
  });
});

test("as many items as fit are taken, and the first always", () => {
  const items = Array.from({ length: 100 }, (_, i) => ({
    i,
    text: "y".repeat(1000),
  }));
  const { items: taken, more } = fitted(items);
  expect(more).toBe(true);
  expect(taken.length).toBeGreaterThan(10);
  expect(
    new TextEncoder().encode(JSON.stringify(taken)).length,
  ).toBeLessThanOrEqual(RESULT_BUDGET);
  expect(fitted(items.slice(0, 3))).toEqual({
    items: items.slice(0, 3),
    more: false,
  });
  const huge = [{ text: "z".repeat(RESULT_BUDGET) }, { text: "" }];
  expect(fitted(huge)).toEqual({ items: [huge[0]!], more: true });
});

test("a full result, with its copy in text, fits a message of the channel", () => {
  // The worst a character can be: a control character, escaped as six.
  const worst = "\u0001".repeat(SHOWN_NOTES);
  const items = Array.from({ length: 50 }, () => ({
    title: "\u0001".repeat(1024),
    ...shownNotes(worst + "more"),
  }));
  const value = { items: fitted(items).items, more: true };
  const text = JSON.stringify(value);
  const response = JSON.stringify({
    jsonrpc: "2.0",
    id: 1,
    result: {
      content: [{ type: "text", text }],
      structuredContent: value,
      isError: false,
    },
  });
  expect(new TextEncoder().encode(response).length).toBeLessThanOrEqual(
    64 * 1024,
  );
});
