import { describe, expect, it } from "vitest";
import { addSpec, archiveSpec, changeSpec, moveSpec, restoreSpec, splitClasses, toSpecs } from "../../../src/projects/settings/classEdit";
import { projectClass } from "../../helpers/projects";

const A = projectClass({ id: "a", name: "car", color: "#111111" });
const B = projectClass({ id: "b", name: "bus", position: 1 });
const OLD = projectClass({ id: "z", name: "old", archived: true });

describe("classEdit", () => {
  it("splits active from archived and turns the active ones into specs", () => {
    const { active, archived } = splitClasses([A, B, OLD]);
    expect(archived).toEqual([OLD]);
    expect(toSpecs(active)).toEqual([
      { id: "a", name: "car", color: "#111111" },
      { id: "b", name: "bus", color: null },
    ]);
  });

  it("changes one class and leaves the others", () => {
    const specs = changeSpec(toSpecs([A, B]), "b", { name: "coach" });
    expect(specs.map((spec) => spec.name)).toEqual(["car", "coach"]);
  });

  it("moves a class one place, and not past an end or for an unknown id", () => {
    const specs = toSpecs([A, B]);
    expect(moveSpec(specs, "a", 1).map((spec) => spec.id)).toEqual(["b", "a"]);
    expect(moveSpec(specs, "a", -1)).toEqual(specs);
    expect(moveSpec(specs, "b", 1)).toEqual(specs);
    expect(moveSpec(specs, "nope", 1)).toEqual(specs);
  });

  it("archives by leaving the class out, adds without an id and restores with its id", () => {
    const specs = toSpecs([A, B]);
    expect(archiveSpec(specs, "a").map((spec) => spec.id)).toEqual(["b"]);
    const added = addSpec(specs, "van");
    expect(added[2]).toMatchObject({ name: "van" });
    expect(added[2]).not.toHaveProperty("id");
    expect(restoreSpec(specs, OLD)[2]).toEqual({ id: "z", name: "old", color: null });
  });
});
