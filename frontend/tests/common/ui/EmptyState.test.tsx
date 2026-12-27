import { screen } from "@testing-library/react";
import { Inbox } from "lucide-react";
import { describe, expect, it } from "vitest";
import { EmptyState } from "../../../src/common/ui/EmptyState";
import { renderInRouter } from "../../helpers/render";

describe("EmptyState", () => {
  it("shows icon, sentence, one action and one link", () => {
    const { container } = renderInRouter(
      <EmptyState icon={Inbox} message="Nothing here." action={<button type="button">Do it</button>} link={{ label: "Learn", to: "/learn" }} />,
    );
    expect(screen.getByText("Nothing here.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Do it" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Learn" })).toHaveAttribute("href", "/learn");
    expect(container.querySelector(".empty--page svg")).not.toBeNull();
  });

  it("can be inline and without actions", () => {
    const { container } = renderInRouter(<EmptyState icon={Inbox} message="Empty." size="inline" />);
    expect(container.querySelector(".empty--inline")).not.toBeNull();
    expect(container.querySelector(".empty__actions")).toBeNull();
  });

  it("can have only a link", () => {
    renderInRouter(<EmptyState icon={Inbox} message="Empty." link={{ label: "Go", to: "/go" }} />);
    expect(screen.getByRole("link", { name: "Go" })).toBeInTheDocument();
  });
});
