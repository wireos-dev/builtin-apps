// The questions an app asks the user before an AI agent changes its
// data: a tool that adds, changes, or deletes something waits for the
// user's answer, given in the app's own UI. One question is shown at a
// time, the first asked first.

/** What the user is asked before a change. */
export interface Question {
  /** Such as "Add this event?". */
  readonly title: string;
  /** What is to be done, a line each: the item's title, its day. */
  readonly details: readonly string[];
  /** The label of the button that says yes, such as "Add" or "Delete". */
  readonly confirm: string;
  /** Whether the change loses data, so that the button is drawn red. */
  readonly destructive: boolean;
}

/** Asks the user `question`: true for yes, false for no. */
export type Confirm = (question: Question) => Promise<boolean>;

/** How long a question waits for an answer before it is taken as no:
 * as long as the launcher service waits for a tool that asks. */
export const ANSWER_TIMEOUT_MS = 5 * 60 * 1000;

/** Runs `run` after `ms` milliseconds; the function returned cancels it. */
export type Schedule = (run: () => void, ms: number) => () => void;

const schedule: Schedule = (run, ms) => {
  const timer = setTimeout(run, ms);
  return () => clearTimeout(timer);
};

export interface QuestionsOptions {
  readonly timeoutMs?: number;
  readonly schedule?: Schedule;
}

interface Waiting {
  readonly question: Question;
  readonly resolve: (yes: boolean) => void;
  readonly cancel: () => void;
}

/** The questions asked and not yet answered, first in first out. */
export class Questions {
  private readonly waiting: Waiting[] = [];
  private readonly listeners: (() => void)[] = [];
  private readonly timeoutMs: number;
  private readonly schedule: Schedule;

  constructor(options: QuestionsOptions = {}) {
    this.timeoutMs = options.timeoutMs ?? ANSWER_TIMEOUT_MS;
    this.schedule = options.schedule ?? schedule;
  }

  /** Asks `question` after those asked before it. Unanswered when the
   * time is up, it resolves false and goes away. */
  readonly ask: Confirm = (question) =>
    new Promise<boolean>((resolve) => {
      const waiting: Waiting = {
        question,
        resolve,
        cancel: this.schedule(
          () => this.settle(waiting, false),
          this.timeoutMs,
        ),
      };
      this.waiting.push(waiting);
      this.changed();
    });

  /** The question shown now, if any. */
  get current(): Question | undefined {
    return this.waiting[0]?.question;
  }

  /** How many questions wait, the one shown included. */
  get length(): number {
    return this.waiting.length;
  }

  /** Answers the question shown now; nothing if there is none. */
  answer(yes: boolean): void {
    const first = this.waiting[0];
    if (first !== undefined) {
      this.settle(first, yes);
    }
  }

  /** Calls `listener` when a question is asked or goes away. */
  onChange(listener: () => void): void {
    this.listeners.push(listener);
  }

  private settle(waiting: Waiting, yes: boolean): void {
    const index = this.waiting.indexOf(waiting);
    if (index < 0) {
      return;
    }
    this.waiting.splice(index, 1);
    waiting.cancel();
    waiting.resolve(yes);
    this.changed();
  }

  private changed(): void {
    for (const listener of this.listeners) {
      listener();
    }
  }
}
