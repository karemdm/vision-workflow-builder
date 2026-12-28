import type { ProjectModel, ProjectStorage } from "../../src/projects/settings/settingsApi";
import type { DeleteImpact } from "../../src/projects/trashApi";

/** A linked model with defaults; override what the test is about. */
export function projectModel(overrides: Partial<ProjectModel> = {}): ProjectModel {
  return { id: "m1", name: "Detector", task: "detection", format: "onnx", size_bytes: 2048, class_names: ["car", "person"], ...overrides };
}

/** Sizes of a project's files. */
export const STORAGE: ProjectStorage = { bytes_input: 1024, bytes_output: 2048, bytes_tmp: 0, bytes_items: 1048576 };

/** What a move to the trash takes. */
export function impact(overrides: Partial<DeleteImpact> = {}): DeleteImpact {
  return { tasks: 2, items: 1, runs: 3, bytes: 1048576, active_activities: 0, ...overrides };
}
