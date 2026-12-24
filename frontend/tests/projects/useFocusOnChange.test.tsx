import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { useFocusOnChange } from "../../src/projects/useFocusOnChange";

/** Shows a heading that takes focus when `step` changes. */
function Probe({ step }: { step: string }) {
  const ref = useFocusOnChange<HTMLHeadingElement>(step);
  return (
    <h2 ref={ref} tabIndex={-1}>
      {step}
    </h2>
  );
}

describe("useFocusOnChange", () => {
  it("leaves focus alone on the first render and moves it when the value changes", () => {
    const { rerender } = render(<Probe step="one" />);
    expect(screen.getByRole("heading")).not.toHaveFocus();
    rerender(<Probe step="two" />);
    expect(screen.getByRole("heading", { name: "two" })).toHaveFocus();
  });
});
