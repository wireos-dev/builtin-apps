import { expect, test } from "bun:test";
import {
  Engine,
  type Key,
  type Operator,
  formatNumber,
} from "../src/engine.ts";

const OPERATORS: Record<string, Operator> = {
  "+": "add",
  "-": "subtract",
  "*": "multiply",
  "/": "divide",
};

function key(c: string): Key {
  const operator = OPERATORS[c];
  if (operator) return { kind: "operator", operator };
  if (c >= "0" && c <= "9") return { kind: "digit", digit: Number(c) };
  const kinds = {
    ".": "point",
    "=": "equals",
    C: "clear",
    n: "negate",
    "%": "percent",
  } as const;
  if (c in kinds) return { kind: kinds[c as keyof typeof kinds] };
  throw new Error(`unknown key ${c}`);
}

/** Presses keys written as characters and returns the readout. */
function run(keys: string): string {
  const engine = new Engine();
  for (const c of keys.replaceAll(" ", "")) {
    engine.press(key(c));
  }
  return engine.readout;
}

test("enters numbers", () => {
  expect(run("")).toBe("0");
  expect(run("007")).toBe("7");
  expect(run("1.5")).toBe("1.5");
  expect(run(".5")).toBe("0.5");
  expect(run("1..2")).toBe("1.2");
  expect(run("1234567890")).toBe("123456789");
});

test("calculates", () => {
  expect(run("7*6=")).toBe("42");
  expect(run("1+2=")).toBe("3");
  expect(run("5-8=")).toBe("-3");
  expect(run("1/4=")).toBe("0.25");
  expect(run("0.1+0.2=")).toBe("0.3");
});

test("applies operators left to right and shows running result", () => {
  expect(run("2+3*")).toBe("5");
  expect(run("2+3*4=")).toBe("20");
});

test("second operator replaces first", () => {
  expect(run("6+*2=")).toBe("12");
});

test("equals without operand uses readout", () => {
  expect(run("5+=")).toBe("10");
});

test("continues from result", () => {
  expect(run("2+3=*4=")).toBe("20");
  // A digit after equals starts over.
  expect(run("2+3=7")).toBe("7");
});

test("rounds to readout width", () => {
  expect(run("2/3=")).toBe("0.66666667");
  expect(run("1/3*3=")).toBe("1");
});

test("an exact tie at the last digit rounds away from zero", () => {
  // Each result is a binary fraction, so the digit after the last one
  // shown is exactly 5: a pocket calculator rounds it up, where
  // rounding to even would give 0.00195312, 100000000, and 10000000.2.
  expect(run("1/512=")).toBe("0.00195313");
  expect(run("200000001/2=")).toBe("100000001");
  expect(run("40000001/4=")).toBe("10000000.3");
  expect(run("0-1/512=")).toBe("-0.00195313");
});

test("negates", () => {
  expect(run("5n")).toBe("-5");
  expect(run("5nn")).toBe("5");
  expect(run("3+n2=")).toBe("1");
  expect(run("2*3=n")).toBe("-6");
});

test("percent divides by 100", () => {
  expect(run("50%")).toBe("0.5");
  expect(run("200+10%=")).toBe("200.1");
});

test("errors on division by zero and overflow", () => {
  expect(run("1/0=")).toBe("Error");
  expect(run("999999999+1=")).toBe("Error");
  expect(run("99999*99999=")).toBe("Error");
});

test("recovers from error", () => {
  expect(run("1/0=+")).toBe("0");
  expect(run("1/0=4")).toBe("4");
  expect(run("1/0=C")).toBe("0");
});

test("clears", () => {
  expect(run("12+3C")).toBe("0");
  expect(run("12+3C4=")).toBe("4");
});

test("selects the pending operator until an operand is entered", () => {
  const engine = new Engine();
  engine.press(key("2"));
  engine.press(key("+"));
  expect(engine.selectedOperator).toBe("add");
  engine.press(key("3"));
  expect(engine.selectedOperator).toBeUndefined();
  engine.press(key("="));
  expect(engine.selectedOperator).toBeUndefined();
});

test("formats numbers", () => {
  expect(formatNumber(0)).toBe("0");
  expect(formatNumber(-0)).toBe("0");
  expect(formatNumber(1e-12)).toBe("0");
  expect(formatNumber(123456789.0)).toBe("123456789");
  expect(formatNumber(999999999.7)).toBeUndefined();
  expect(formatNumber(Number.NaN)).toBeUndefined();
});

test("negating zero starts a negative number", () => {
  expect(run("n5")).toBe("-5");
  expect(run("n.5")).toBe("-0.5");
  expect(run("12Cn7")).toBe("-7");
  expect(run("n5+3=")).toBe("-2");
  // Twice cancels out.
  expect(run("nn5")).toBe("5");
});

test("equals again keeps the result", () => {
  // Unlike some calculators, equals does not repeat the last
  // operation.
  expect(run("2+3==")).toBe("5");
});

test("percent of the readout can be the right operand", () => {
  expect(run("200+%=")).toBe("202");
});

test("an operator shows an error too and a digit starts over", () => {
  expect(run("1/0+")).toBe("Error");
  expect(run("1/0+5")).toBe("5");
});

test("errors on negative overflow and rounds at the edge", () => {
  expect(run("0-999999999-1=")).toBe("Error");
  expect(run("999999999*0.5=")).toBe("500000000");
});

test("entry stops at the digit limit", () => {
  expect(run("0.123456789")).toBe("0.12345678");
  // No point after nine digits: nothing could follow it.
  expect(run("123456789.")).toBe("123456789");
});

test("formats numbers at the edges of the readout", () => {
  expect(formatNumber(0.9999999999)).toBe("1");
  expect(formatNumber(999999999.4)).toBe("999999999");
  expect(formatNumber(-0.000000001)).toBe("0");
  expect(formatNumber(-123.456)).toBe("-123.456");
});

test("a key the engine does not know is an error that keeps the readout", () => {
  const engine = new Engine();
  engine.press(key("4"));
  // Keys come from the calculator's own buttons, so these are mistakes
  // in the program, not in what the user does: they throw.
  expect(() => engine.press({ kind: "digit", digit: 10 })).toThrow(
    "not a digit: 10",
  );
  expect(() => engine.press({ kind: "digit", digit: 1.5 })).toThrow();
  expect(() => engine.press({ kind: "sqrt" } as unknown as Key)).toThrow(
    'unexpected {"kind":"sqrt"}',
  );
  expect(engine.readout).toBe("4");
  // An operator it does not know fails when it is applied.
  engine.press({ kind: "operator", operator: "power" as Operator });
  engine.press(key("2"));
  expect(() => engine.press(key("="))).toThrow('unexpected "power"');
});
