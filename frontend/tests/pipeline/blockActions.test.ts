import { describe, expect, it, vi, type Mock } from "vitest";
import { BLOCK_ACTION_ORDER, RUN_KEYS, blockActions, type BlockActionId } from "../../src/pipeline/blockActions";
import { createI18n } from "../../src/i18n/i18n";

const t = createI18n("en").t;
const pt = createI18n("pt").t;

/** A spy for every action. */
function allHandlers(): Record<BlockActionId, Mock<() => void>> {
  const handlers = {} as Record<BlockActionId, Mock<() => void>>;
  for (const id of BLOCK_ACTION_ORDER) {
    handlers[id] = vi.fn();
  }
  return handlers;
}

describe("blockActions", () => {
  it("lists every offered action in the shared order, with its label, shortcut, danger and dialog marks", () => {
    const actions = blockActions(allHandlers(), t);
    expect(actions.map((action) => action.label)).toEqual(["Open", "Parameters", "Run block", "Run from here", "Stop block…", "Last run", "Connect…", "Show on canvas", "Remove"]);
    expect(actions.filter((action) => action.keys !== undefined).map((action) => [action.id, action.keys])).toEqual([
      ["runBlock", RUN_KEYS.block],
      ["runFrom", RUN_KEYS.from],
    ]);
    expect(actions.filter((action) => action.danger).map((action) => action.id)).toEqual(["remove"]);
    expect(actions.filter((action) => action.dialog).map((action) => action.id)).toEqual(["stop", "connect"]);
  });

  it("says bloco and Remover in pt, never etapa or Excluir", () => {
    const labels = blockActions(allHandlers(), pt).map((action) => action.label);
    expect(labels).toEqual(expect.arrayContaining(["Remover", "Parâmetros", "Parar bloco…"]));
    expect(labels.join(" ")).not.toMatch(/etapa|Excluir/i);
  });

  it("leaves out the actions without a handler", () => {
    const open = vi.fn();
    const actions = blockActions({ open, lastRun: vi.fn() }, t);
    expect(actions.map((action) => action.id)).toEqual(["open", "lastRun"]);
    actions[0]?.onSelect();
    expect(open).toHaveBeenCalledOnce();
  });

  it("keeps the run actions listed but inactive while a run starts, and the others working", () => {
    const handlers = allHandlers();
    const actions = blockActions(handlers, t, true);
    for (const action of actions) {
      action.onSelect();
    }
    expect(actions.filter((action) => action.disabled).map((action) => action.id)).toEqual(["runBlock", "runFrom"]);
    expect(handlers.runBlock).not.toHaveBeenCalled();
    expect(handlers.runFrom).not.toHaveBeenCalled();
    expect(handlers.open).toHaveBeenCalledOnce();
  });
});
