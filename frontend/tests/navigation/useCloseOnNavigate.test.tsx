import { act } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { useCloseOnNavigate } from "../../src/navigation/useCloseOnNavigate";
import { renderInRouter } from "../helpers/render";

/** Calls the hook with a handler passed through a global spy. */
function Probe({ onNavigate }: { onNavigate: () => void }): null {
  useCloseOnNavigate(onNavigate);
  return null;
}

describe("useCloseOnNavigate", () => {
  it("calls the handler on a route change, not on the first render", async () => {
    const onNavigate = vi.fn();
    const { router } = renderInRouter(<Probe onNavigate={onNavigate} />);
    expect(onNavigate).not.toHaveBeenCalled();
    await act(() => router.navigate("/next"));
    expect(onNavigate).toHaveBeenCalledOnce();
  });
});
