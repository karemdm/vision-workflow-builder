import { screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { TrashLink } from "../../../src/projects/list/TrashLink";
import { installFakeApi, requests } from "../../helpers/api";
import { renderInRouter } from "../../helpers/render";
import { projectPage, trashed } from "../../helpers/projects";

describe("TrashLink", () => {
  it("shows the count and links to the Trash while it holds something", async () => {
    installFakeApi(() => projectPage([trashed()], { total: 3 }));
    renderInRouter(<TrashLink />);
    expect(await screen.findByRole("link", { name: "Trash (3)" })).toHaveAttribute("href", "/settings/trash");
  });

  it("shows nothing while the trash is empty", async () => {
    installFakeApi(() => projectPage([]));
    renderInRouter(<TrashLink />);
    await waitFor(() => expect(requests).toHaveLength(1));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });
});
