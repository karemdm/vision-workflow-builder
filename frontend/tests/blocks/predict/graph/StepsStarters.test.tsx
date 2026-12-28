import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { StepsStarter } from "../../../../src/blocks/predict/graph/starters";
import { StepsStarters } from "../../../../src/blocks/predict/graph/StepsStarters";
import { installFakeApi, requests } from "../../../helpers/api";
import { envelope } from "../../../helpers/data";
import { renderWithProviders } from "../../../helpers/render";
import { node } from "../../../helpers/workflow";

/** A one-node template. */
function starter(id: string, order: number, recommended = false, available = true): StepsStarter {
  return { id, order, recommended, available, document: { schema_version: 1, nodes: [{ id: "nms", block: "nms@1" }], edges: [] } };
}

/** Renders the empty state over the given template answer; returns the start callback. */
function renderStarters(answer: unknown, language?: "en" | "pt") {
  installFakeApi(() => answer);
  const onStart = vi.fn();
  return { onStart, ...renderWithProviders(<StepsStarters onStart={onStart} />, { language }) };
}

const TEMPLATES = { items: [starter("blank", 8), starter("detect", 2, true), starter("other", 1, false, false)] };

describe("StepsStarters", () => {
  it.each([
    ["en", "Start from:", "These prediction steps have no saved version yet.", ["One detector", "Blank"]],
    ["pt", "Começar de:", "Estes passos da predição ainda não têm versão salva.", ["Um detector", "Em branco"]],
  ] as const)("offers the templates this server can use in catalog order (%s)", async (language, label, message, names) => {
    renderStarters(TEMPLATES, language);
    const group = await screen.findByRole("group", { name: label });
    expect(screen.getByText(message)).toBeInTheDocument();
    expect(within(group).getAllByRole("button").map((button) => button.textContent)).toEqual(names);
    expect(within(group).getByRole("button", { name: names[0] })).toHaveClass("btn--primary");
    expect(within(group).getByRole("button", { name: names[1] })).toHaveClass("btn--secondary");
  });

  it("names a template it has no text for by its id, and opens its document", async () => {
    const { onStart } = renderStarters({ items: [starter("street", 1)] });
    fireEvent.click(await screen.findByRole("button", { name: "street" }));
    expect(onStart).toHaveBeenCalledWith({ schema_version: 1, nodes: [node("nms")], edges: [] });
  });

  it("says when the templates could not be loaded, and tries again", async () => {
    renderStarters(envelope(500, "boom"));
    expect(await screen.findByText("The templates could not be loaded.")).toBeInTheDocument();
    const before = requests.length;
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(requests.length).toBeGreaterThan(before));
  });
});
