import { expect, test } from "bun:test";
import {
  ANSWER_TIMEOUT_MS,
  type Question,
  Questions,
  type Schedule,
} from "../src/confirm.ts";

const ADD: Question = {
  title: "Add this event?",
  details: ["Lunch", "Wed, Dec 30, 12:00 PM"],
  confirm: "Add",
  destructive: false,
};
const DELETE: Question = {
  title: "Delete this event?",
  details: ["Lunch"],
  confirm: "Delete",
  destructive: true,
};

/** A clock that runs only when told to. */
function clock(): { schedule: Schedule; advance: (ms: number) => void } {
  let now = 0;
  const timers = new Set<{ at: number; run: () => void }>();
  return {
    schedule: (run, ms) => {
      const timer = { at: now + ms, run };
      timers.add(timer);
      return () => timers.delete(timer);
    },
    advance: (ms) => {
      now += ms;
      for (const timer of [...timers]) {
        if (timer.at <= now) {
          timers.delete(timer);
          timer.run();
        }
      }
    },
  };
}

test("a question is answered yes or no", async () => {
  const questions = new Questions({ schedule: clock().schedule });
  expect(questions.current).toBeUndefined();
  const yes = questions.ask(ADD);
  expect(questions.current).toEqual(ADD);
  questions.answer(true);
  expect(await yes).toBe(true);
  expect(questions.current).toBeUndefined();

  const no = questions.ask(DELETE);
  questions.answer(false);
  expect(await no).toBe(false);
});

test("questions are shown one at a time, the first asked first", async () => {
  const questions = new Questions({ schedule: clock().schedule });
  const first = questions.ask(ADD);
  const second = questions.ask(DELETE);
  expect(questions.current).toEqual(ADD);
  expect(questions.length).toBe(2);
  questions.answer(false);
  expect(questions.current).toEqual(DELETE);
  questions.answer(true);
  expect([await first, await second]).toEqual([false, true]);
  // With nothing asked, an answer does nothing.
  questions.answer(true);
  expect(questions.length).toBe(0);
});

test("a question not answered in time is taken as no", async () => {
  const { schedule, advance } = clock();
  const questions = new Questions({ schedule });
  const late = questions.ask(ADD);
  advance(ANSWER_TIMEOUT_MS / 2);
  const later = questions.ask(DELETE);
  advance(ANSWER_TIMEOUT_MS / 2);
  expect(await late).toBe(false);
  // Each waits from when it was asked.
  expect(questions.current).toEqual(DELETE);
  questions.answer(true);
  expect(await later).toBe(true);
  // An answered question's timer is gone.
  advance(ANSWER_TIMEOUT_MS);
  expect(questions.length).toBe(0);
});

test("listeners hear of each question asked and gone", () => {
  const questions = new Questions({ schedule: clock().schedule });
  let changes = 0;
  questions.onChange(() => changes++);
  void questions.ask(ADD);
  void questions.ask(DELETE);
  questions.answer(true);
  questions.answer(false);
  questions.answer(false);
  expect(changes).toBe(4);
});

test("the real timer takes an unanswered question as no", async () => {
  const questions = new Questions({ timeoutMs: 5 });
  expect(await questions.ask(ADD)).toBe(false);
  expect(questions.current).toBeUndefined();
});
