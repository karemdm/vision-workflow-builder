import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { BUILTINS, currentEditor, installInspectorApi, model, renderInspector } from "../../helpers/inspector";
import { block, edge, node, workflowDocument } from "../../helpers/workflow";

const params = () => currentEditor().document.nodes[0]?.params;

describe("ParamEntry", () => {
  it("shows a share as a percent hint in the field's description", () => {
    installInspectorApi();
    renderInspector(workflowDocument([node("d", "nms@1", { params: { iou_threshold: 0.125 } })]));
    expect(screen.getByRole("textbox", { name: /Overlap limit \(IoU\)/ })).toHaveAccessibleDescription(/= 12\.5 %/);
  });

  it("commits a value out of bounds and reports it under the field", async () => {
    installInspectorApi();
    const user = userEvent.setup();
    renderInspector(workflowDocument([node("n", "nms@1")]));
    const iou = screen.getByRole("textbox", { name: /Overlap limit/ });
    await user.clear(iou);
    await user.type(iou, "1.5{Enter}");
    expect(params()).toEqual({ iou_threshold: 1.5 });
    expect(iou).toHaveAttribute("aria-invalid", "true");
    expect(iou).toHaveAccessibleDescription(/Enter a number from 0 to 1\./);
  });

  it("resets a changed field and moves the focus to its input", async () => {
    installInspectorApi();
    const user = userEvent.setup();
    renderInspector(workflowDocument([node("n", "nms@1", { params: { iou_threshold: 0.3 } })]));
    await user.click(screen.getByRole("button", { name: "Reset to default" }));
    expect(params()).toEqual({});
    expect(screen.getByRole("textbox", { name: /Overlap limit/ })).toHaveFocus();
    expect(screen.queryByRole("button", { name: "Reset to default" })).not.toBeInTheDocument();
  });

});

describe("ParamEntry notes", () => {
  it("makes a dependent field read-only with a note while its switch is off", () => {
    installInspectorApi();
    renderInspector(workflowDocument([node("s", "stitch@1", { params: { drop_cut_boxes: false } })]));
    const cover = screen.getByRole("textbox", { name: "Cover needed to replace" });
    expect(cover).toHaveAttribute("readonly");
    expect(cover).toHaveAccessibleDescription(/Used only when Drop boxes cut by a tile border is on\./);
  });

  it("makes the IoU of a Detect block read-only with a note while its model applies its own NMS, keeping the value", async () => {
    installInspectorApi({ models: [model({ head: "end_to_end" })] });
    renderInspector(workflowDocument([node("d", "detect@1", { params: { model_id: "m1", iou_threshold: 0.3 }, class_set: [] })]), { focusNode: "d" });
    await screen.findByText("NMS in model");
    const iou = screen.getByRole("textbox", { name: /Overlap to merge \(IoU\)/ });
    expect(iou).toHaveAttribute("readonly");
    expect(iou).toHaveAccessibleDescription(/Not used: this model applies its own NMS\./);
    expect(params()).toEqual({ model_id: "m1", iou_threshold: 0.3 });
  });

  it("says a switch needs the tiles input until it is connected", () => {
    installInspectorApi();
    const { unmount } = renderInspector(workflowDocument([node("s", "stitch@1")]));
    expect(screen.getByRole("checkbox", { name: /Drop boxes cut/ })).toHaveAccessibleDescription(/Needs the tiles input connected to work\./);
    unmount();
    renderInspector(workflowDocument([node("s", "stitch@1"), node("t", "slice@1")], [edge("t", "s", "tiles", "tiles")]));
    expect(screen.getByRole("checkbox", { name: /Drop boxes cut/ })).not.toHaveAccessibleDescription(/connected to work/);
  });

  it("shows paired bounds side by side, says when the minimum is above the maximum, and resets both", async () => {
    installInspectorApi();
    const user = userEvent.setup();
    renderInspector(workflowDocument([node("f", "score_size_filter@1", { params: { min_width: 50, max_width: 20 } })]));
    const width = screen.getByRole("group", { name: /^Width/ });
    expect(within(width).getByRole("textbox", { name: "Minimum, pixels" })).toHaveValue("50");
    const max = within(width).getByRole("textbox", { name: "Maximum, pixels" });
    expect(max).toHaveAttribute("aria-invalid", "true");
    expect(width).toHaveAccessibleDescription(/The minimum is above the maximum\./);
    await user.click(screen.getAllByRole("button", { name: "Reset to default" })[0] as HTMLElement);
    expect(params()).toEqual({});
    expect(within(width).getByRole("textbox", { name: "Maximum, pixels" })).toHaveAttribute("placeholder", "No limit");
  });

  it("clears an optional maximum to no limit", async () => {
    installInspectorApi();
    const user = userEvent.setup();
    renderInspector(workflowDocument([node("f", "score_size_filter@1", { params: { max_height: 30 } })]));
    const max = within(screen.getByRole("group", { name: /^Height/ })).getByRole("textbox", { name: "Maximum, pixels" });
    await user.clear(max);
    await user.tab();
    expect(params()).toEqual({});
  });

  it("puts a server message under its field", () => {
    installInspectorApi();
    renderInspector(workflowDocument([node("n", "nms@1")]), {
      issues: [{ code: "workflow_invalid_params", message: "bad", node_id: "n", params: { param: "iou_threshold" } }],
    });
    expect(screen.getByRole("textbox", { name: /Overlap limit/ })).toHaveAccessibleDescription(/This value is not valid for this block\./);
  });

  it("labels a parameter it does not know by its schema title, and shows an object read-only", () => {
    installInspectorApi();
    const odd = block({ type: "odd", name_key: "workflowEditor.blocks.nms.name", help_key: "workflowEditor.blocks.nms.help", params_schema: { properties: { shape: { title: "Shape", type: "object", default: { a: 1 } } } } });
    renderInspector(workflowDocument([node("o", "odd@1")]), { catalog: [...BUILTINS, odd] });
    const shape = screen.getByRole("textbox", { name: "Shape" });
    expect(shape).toHaveValue('{"a":1}');
    expect(shape).toHaveAttribute("readonly");
  });
});
