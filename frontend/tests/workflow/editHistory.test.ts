import { describe, expect, it } from "vitest";
import { HISTORY_LIMIT, amend, record, redo, startHistory, undo } from "../../src/workflow/editHistory";

describe("editHistory", () => {
  it("records, undoes and redoes with the action of each step", () => {
    const one = record(startHistory<string, string>("a"), "b", "to b");
    const two = record(one, "c", "to c");
    const back = undo(two);
    expect([back.present, back.past.at(-1)?.action, back.future.at(-1)?.action]).toEqual(["b", "to b", "to c"]);
    const again = redo(back);
    expect([again.present, again.future, again.past.at(-1)?.action]).toEqual(["c", [], "to c"]);
    expect(record(back, "d", "to d").future).toEqual([]);
  });

  it("ignores no-op actions and empty undo or redo", () => {
    const history = startHistory<string, string>("a");
    expect(record(history, "a", "same")).toBe(history);
    expect(undo(history)).toBe(history);
    expect(redo(history)).toBe(history);
  });

  it("keeps at most the limit of steps", () => {
    let history = startHistory<number, string>(0);
    for (let step = 1; step <= HISTORY_LIMIT + 5; step += 1) {
      history = record(history, step, `step ${step}`);
    }
    expect([history.past.length, history.past[0]?.state]).toEqual([HISTORY_LIMIT, 5]);
  });

  it("amends the present without a new step, dropping the redo steps", () => {
    const history = undo(record(record(startHistory<string, string>("a"), "b", "to b"), "c", "to c"));
    const amended = amend(history, "b2");
    expect([amended.present, amended.past.length, amended.future]).toEqual(["b2", 1, []]);
    expect(amend(amended, "b2")).toBe(amended);
  });
});
