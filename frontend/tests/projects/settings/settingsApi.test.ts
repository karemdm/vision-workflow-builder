import { describe, expect, it } from "vitest";
import {
  getDeleteImpact,
  getStorage,
  importModel,
  linkModel,
  listClasses,
  listProjectModels,
  moveToTrash,
  unlinkModel,
  updateProject,
} from "../../../src/projects/settings/settingsApi";
import { installFakeApi, requests } from "../../helpers/api";
import { project } from "../../helpers/projects";

/** The method, path and body of the only request made. */
function sent(): [string, string, unknown] {
  const request = requests[0];
  return [request?.method ?? "", `${request?.url.pathname.replace("/api/v1", "")}${request?.url.search}`, request?.body];
}

describe("settingsApi", () => {
  it.each([
    ["updates the project fields", () => updateProject("p 1", { description: "" }), ["PATCH", "/projects/p%201", { description: "" }]],
    ["lists the classes with the archived ones", () => listClasses("p1"), ["GET", "/projects/p1/classes?include_archived=true", undefined]],
    ["lists the linked models", () => listProjectModels("p1"), ["GET", "/projects/p1/models", undefined]],
    ["links a model", () => linkModel("p1", "m1"), ["PUT", "/projects/p1/models/m1", undefined]],
    ["reads the storage", () => getStorage("p1"), ["GET", "/projects/p1/storage", undefined]],
    ["reads the delete impact", () => getDeleteImpact("p1"), ["GET", "/projects/p1/delete-impact", undefined]],
    ["moves to the trash", () => moveToTrash("p1"), ["POST", "/projects/p1/trash", undefined]],
  ] as const)("%s", async (_name, call, expected) => {
    installFakeApi(() => project());
    await call();
    expect(sent()).toEqual(expected);
  });

  it("removes a model and gets no body back", async () => {
    installFakeApi(() => new Response(null, { status: 204 }));
    await expect(unlinkModel("p1", "m1")).resolves.toBeUndefined();
    expect(sent().slice(0, 2)).toEqual(["DELETE", "/projects/p1/models/m1"]);
  });

  it("imports a model for the project, sending the name only when it has one", async () => {
    installFakeApi(() => ({}));
    await importModel("p1", "C:\\m.onnx", "  ");
    await importModel("p1", "C:\\m.onnx", " Det ");
    expect(requests.map((request) => request.body)).toEqual([{ path: "C:\\m.onnx" }, { path: "C:\\m.onnx", name: "Det" }]);
    expect(requests[0]?.url.search).toBe("?project_id=p1");
  });
});
