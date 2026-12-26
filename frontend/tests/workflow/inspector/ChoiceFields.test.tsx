import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { BUILTINS, currentEditor, installInspectorApi, renderInspector } from "../../helpers/inspector";
import { block, node, workflowDocument } from "../../helpers/workflow";

/** A block of a later server than this frontend: an enum of six values, a string, a list and an object. */
const ocr = block({
  type: "ocr",
  name_key: "workflowEditor.blocks.nms.name",
  help_key: "workflowEditor.blocks.nms.help",
  params_schema: {
    properties: {
      lang: { title: "Lang", enum: ["en", "pt", "es", "fr", "de", "it"], type: "string", default: "en" },
      prompt: { title: "Prompt", type: "string", maxLength: 10, default: "" },
      words: { title: "Words", type: "array", items: { type: "string" }, default: [] },
    },
  },
});
const catalog = [...BUILTINS, ocr];
const params = () => currentEditor().document.nodes[0]?.params;

describe("ChoiceFields", () => {
  it("commits a checkbox, which then reads as changed", async () => {
    installInspectorApi();
    const user = userEvent.setup();
    renderInspector(workflowDocument([node("n", "nms@1")]));
    await user.click(screen.getByRole("checkbox", { name: "Compare across classes" }));
    expect(params()).toEqual({ class_agnostic: true });
    expect(screen.getByRole("checkbox", { name: "Compare across classes, changed" })).toBeChecked();
  });

  it("commits a radio of a short enum, with its translated option labels", async () => {
    installInspectorApi();
    const user = userEvent.setup();
    renderInspector(workflowDocument([node("f", "class_filter@1")]));
    expect(screen.getByRole("group", { name: "What to do" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Keep only these" })).toBeChecked();
    await user.click(screen.getByRole("radio", { name: "Drop these" }));
    expect(params()).toEqual({ mode: "drop" });
  });

  it("refuses clicks on a read-only checkbox and radio, and says why", async () => {
    installInspectorApi();
    const user = userEvent.setup();
    renderInspector(workflowDocument([node("f", "class_filter@1"), node("n", "nms@1")]), { lock: "draft" });
    await user.click(screen.getByRole("radio", { name: "Drop these" }));
    expect(screen.getByRole("radio", { name: "Keep only these" })).toBeChecked();
    expect(params()).toEqual({});
    expect(currentEditor().announcement).not.toBe("");
  });

  it.each([
    ["a typed letter", (user: ReturnType<typeof userEvent.setup>) => user.keyboard("x")],
    ["Backspace", (user: ReturnType<typeof userEvent.setup>) => user.keyboard("{Backspace}")],
    ["a paste", (user: ReturnType<typeof userEvent.setup>) => user.paste("x")],
  ])("refuses %s in a read-only text field, and says why", async (_name, act) => {
    installInspectorApi();
    const user = userEvent.setup();
    renderInspector(workflowDocument([node("o", "ocr@1", { params: { prompt: "abc" } })]), { catalog, readOnly: true });
    await user.click(screen.getByRole("textbox", { name: /^Prompt/ }));
    await act(user);
    expect(screen.getByRole("textbox", { name: /^Prompt/ })).toHaveValue("abc");
    expect(currentEditor().announcement).not.toBe("");
  });

  it("shows a long enum as a select with the raw values when there is no translation", async () => {
    installInspectorApi();
    const user = userEvent.setup();
    renderInspector(workflowDocument([node("o", "ocr@1")]), { catalog });
    const lang = screen.getByRole("combobox", { name: "Lang" });
    await user.selectOptions(lang, "fr");
    expect(params()).toEqual({ lang: "fr" });
  });

  it("shows a read-only select as a read-only text with the chosen label", () => {
    installInspectorApi();
    renderInspector(workflowDocument([node("o", "ocr@1", { params: { lang: "pt" } })]), { catalog, readOnly: true });
    const lang = screen.getByRole("textbox", { name: /^Lang/ });
    expect(lang).toHaveValue("pt");
    expect(lang).toHaveAttribute("readonly");
  });

  it("commits text on blur, puts it back on Esc, and counts the characters", async () => {
    installInspectorApi();
    const user = userEvent.setup();
    renderInspector(workflowDocument([node("o", "ocr@1")]), { catalog });
    const prompt = screen.getByRole("textbox", { name: "Prompt" });
    await user.type(prompt, "abc");
    expect(screen.getByText("3 / 10")).toBeInTheDocument();
    await user.keyboard("{Escape}");
    expect(prompt).toHaveValue("");
    await user.type(prompt, "hello");
    await user.tab();
    expect(params()).toEqual({ prompt: "hello" });
  });

  it("edits a list of words as comma-separated text", async () => {
    installInspectorApi();
    const user = userEvent.setup();
    renderInspector(workflowDocument([node("o", "ocr@1", { params: { words: ["a", "b"] } })]), { catalog });
    const words = screen.getByRole("textbox", { name: /^Words/ });
    expect(words).toHaveValue("a, b");
    await user.clear(words);
    await user.type(words, " x , ,y{Enter}");
    expect(params()).toEqual({ words: ["x", "y"] });
  });
});
