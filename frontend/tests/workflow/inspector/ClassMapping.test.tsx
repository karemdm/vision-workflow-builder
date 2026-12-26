import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { envelope } from "../../helpers/data";
import { catalogClass, currentEditor, installInspectorApi, model, renderInspector } from "../../helpers/inspector";
import { node, workflowDocument } from "../../helpers/workflow";

const CLASSES = [catalogClass("c1", "car", 0), catalogClass("c2", "person", 1), catalogClass("c3", "vehicle", 2)];
const VEHICLES = model({ class_names: ["car", "person", "bicycle"] });
const classSet = () => currentEditor().document.nodes[0]?.class_set;
const detect = (classes: (string | null)[], params: Record<string, unknown> = { model_id: "m1" }) => workflowDocument([node("d", "detect@1", { params, class_set: classes })]);
const select = (modelClass: string, row: number) => screen.getByRole("combobox", { name: `Project class for ${modelClass}, row ${row}` });

describe("ClassMapping", () => {
  it.each([
    ["no model chosen", { models: [VEHICLES], classes: CLASSES }, {}, "Choose a model first. Its classes appear here."],
    ["the classes failing", { models: [VEHICLES], classes: envelope(403, "forbidden") }, { model_id: "m1" }, "Could not load the project's classes."],
    ["the model missing", { models: [VEHICLES], classes: CLASSES }, { model_id: "gone" }, "Choose a model to check these classes."],
  ])("says so with %s", async (_case, answers, params, text) => {
    installInspectorApi(answers);
    renderInspector(detect(["c3", null], params));
    expect(await screen.findByText(new RegExp(text.replace(/[.()]/g, "\\$&")))).toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
  });

  it("lists the stored classes read-only when the model is missing", async () => {
    installInspectorApi({ models: [VEHICLES], classes: CLASSES });
    renderInspector(detect(["c3", null, "c1"], { model_id: "gone" }));
    await screen.findByText("Choose a model to check these classes.");
    expect(screen.getAllByRole("listitem").map((item) => item.textContent)).toEqual(["vehicle", "Not used", "car"]);
  });

  it("is hidden while no model is imported", async () => {
    installInspectorApi({ models: [], classes: CLASSES });
    renderInspector(detect([], {}));
    await screen.findByText(/No model yet\./);
    expect(screen.queryByText("Classes of this block")).not.toBeInTheDocument();
  });

  it("matches at once when only empty rows change, keeps hand-made rows with Keep mine, and Esc cancels", async () => {
    installInspectorApi({ models: [model({ class_names: ["car", "person", "vehicle"] })], classes: CLASSES });
    const user = userEvent.setup();
    renderInspector(detect([null, "c3"]));
    await user.click(await screen.findByRole("button", { name: "Match by name" }));
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("button", { name: "Keep mine" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Match by name" }));
    await user.click(screen.getByRole("button", { name: "Keep mine" }));
    expect(classSet()).toEqual(["c1", "c3"]);
    await user.selectOptions(select("vehicle", 3), "");
    await user.selectOptions(select("person", 2), "");
    await user.click(screen.getByRole("button", { name: "Match by name" }));
    await waitFor(() => expect(classSet()).toEqual(["c1", "c2", "c3"]));
  });
});
