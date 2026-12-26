// Calculator logic, independent of any UI.
//
// Works like a basic pocket calculator: operators apply left to right as
// they are entered, with no precedence, and pressing an operator shows the
// running result.

/** The most digits the readout shows. */
const MAX_DIGITS = 9;

export type Operator = "add" | "subtract" | "multiply" | "divide";

export type Key =
  | { kind: "digit"; digit: number }
  | { kind: "point" }
  | { kind: "operator"; operator: Operator }
  | { kind: "equals" }
  | { kind: "clear" }
  | { kind: "negate" }
  | { kind: "percent" };

export class Engine {
  private text = "0";
  /** The left operand of the pending operator. */
  private stored = 0;
  private pending: Operator | undefined;
  /** The next digit starts a new number instead of extending the readout. */
  private replaceOnDigit = true;
  /** A number was entered since the last operator, so the next operator
   * or equals has a right operand. */
  private hasOperand = false;
  private error = false;

  /** The text to show. */
  get readout(): string {
    return this.text;
  }

  /** The operator waiting for its right operand, to highlight its key. */
  get selectedOperator(): Operator | undefined {
    return this.hasOperand ? undefined : this.pending;
  }

  press(key: Key): void {
    if (this.error) {
      // After an error only a new number or clear does anything.
      this.reset();
      if (key.kind !== "digit" && key.kind !== "point") {
        return;
      }
    }
    switch (key.kind) {
      case "digit":
        return this.digit(key.digit);
      case "point":
        return this.point();
      case "operator":
        return this.operator(key.operator);
      case "equals":
        return this.equals();
      case "clear":
        return this.reset();
      case "negate":
        return this.negate();
      case "percent":
        this.show(this.value() / 100);
        this.hasOperand = true;
        this.replaceOnDigit = true;
        return;
      default:
        return unreachable(key);
    }
  }

  private reset(): void {
    this.text = "0";
    this.stored = 0;
    this.pending = undefined;
    this.replaceOnDigit = true;
    this.hasOperand = false;
    this.error = false;
  }

  private digit(digit: number): void {
    if (!Number.isInteger(digit) || digit < 0 || digit > 9) {
      throw new Error(`not a digit: ${digit}`);
    }
    this.beginEntry();
    if (digitCount(this.text) >= MAX_DIGITS) {
      return;
    }
    if (this.text === "0") {
      this.text = `${digit}`;
    } else if (this.text === "-0") {
      this.text = `-${digit}`;
    } else {
      this.text += digit;
    }
  }

  private point(): void {
    this.beginEntry();
    if (!this.text.includes(".") && digitCount(this.text) < MAX_DIGITS) {
      this.text += ".";
    }
  }

  private beginEntry(): void {
    if (this.replaceOnDigit) {
      this.text = "0";
      this.replaceOnDigit = false;
    }
    this.hasOperand = true;
  }

  private operator(operator: Operator): void {
    if (this.pending === undefined) {
      this.stored = this.value();
    } else if (this.hasOperand) {
      const result = this.calculate(this.pending);
      if (result === undefined) {
        return;
      }
      this.stored = result;
    }
    // Otherwise a second operator in a row replaces the first.
    this.pending = operator;
    this.replaceOnDigit = true;
    this.hasOperand = false;
  }

  private equals(): void {
    const pending = this.pending;
    this.pending = undefined;
    if (pending !== undefined && this.calculate(pending) === undefined) {
      return;
    }
    this.replaceOnDigit = true;
    this.hasOperand = false;
  }

  private negate(): void {
    const awaitingOperand = this.pending !== undefined && !this.hasOperand;
    if (this.replaceOnDigit && (awaitingOperand || this.text === "0")) {
      // Starts entering a negative number: a right operand, or a first
      // number on a fresh or cleared readout, which the next digit
      // must not replace.
      this.text = "-0";
      this.replaceOnDigit = false;
    } else if (this.text.startsWith("-")) {
      this.text = this.text.slice(1);
    } else {
      this.text = `-${this.text}`;
    }
    this.hasOperand = true;
  }

  /** Applies `operator` to the stored value and the readout, shows the
   * result, and returns it, or shows an error and returns `undefined`. */
  private calculate(operator: Operator): number | undefined {
    const left = this.stored;
    const right = this.value();
    const result = apply(operator, left, right);
    this.show(result);
    return this.error ? undefined : result;
  }

  private show(value: number): void {
    const text = formatNumber(value);
    if (text === undefined) {
      this.reset();
      this.text = "Error";
      this.error = true;
    } else {
      this.text = text;
    }
  }

  private value(): number {
    const value = Number(this.text);
    return Number.isNaN(value) ? 0 : value;
  }
}

function apply(operator: Operator, left: number, right: number): number {
  switch (operator) {
    case "add":
      return left + right;
    case "subtract":
      return left - right;
    case "multiply":
      return left * right;
    case "divide":
      return right === 0 ? Number.NaN : left / right;
    default:
      return unreachable(operator);
  }
}

/** Makes a `switch` that misses a case an error when the program is
 * checked. */
function unreachable(value: never): never {
  throw new Error(`unexpected ${JSON.stringify(value)}`);
}

function digitCount(text: string): number {
  return text.replace(/[^0-9]/g, "").length;
}

/** Formats a value in at most `MAX_DIGITS` digits, or returns `undefined`
 * if it does not fit or is not a number. */
export function formatNumber(value: number): string | undefined {
  if (!Number.isFinite(value)) {
    return undefined;
  }
  const size = Math.abs(value);
  const integerDigits = size < 1 ? 1 : Math.floor(Math.log10(size)) + 1;
  if (integerDigits > MAX_DIGITS) {
    return undefined;
  }
  // `toFixed` rounds an exact tie at the last digit away from zero, as
  // a pocket calculator does: 0.001953125 is shown as 0.00195313. That
  // is meant, and tests pin it; it is not rounding to even.
  let text = value.toFixed(MAX_DIGITS - integerDigits);
  if (text.includes(".")) {
    text = text.replace(/0+$/, "").replace(/\.$/, "");
  }
  if (text === "-0") {
    text = "0";
  }
  // Rounding can add a digit, as in 999999999.7.
  return digitCount(text) <= MAX_DIGITS ? text : undefined;
}
