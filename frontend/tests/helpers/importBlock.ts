import type { Task } from "../../src/data/dataApi";
import type { BlockStateEntry } from "../../src/pipeline/pipelineStateApi";
import type { RunRow } from "../../src/pipeline/runFilesApi";
import { installFakeApi, type FakeRequest } from "./api";
import { envelope, item, paged, preview, task } from "./data";
import { pipelineHandler, type PipelineAnswers } from "./pipeline";
import { runPage, runRow } from "./runFiles";

/** A finished run of the Import block `import_1` that created task `t1`; override what the test is about. */
export function importRun(overrides: Partial<RunRow> = {}): RunRow {
  return runRow({ id: "br_1", block_id: "import_1", block_type: "import_data", outputs: { task_ids: ["t1"] }, ...overrides });
}

/** The state of a block that has never run; override what the test is about. */
export function blockEntry(overrides: Partial<BlockStateEntry> = {}): BlockStateEntry {
  return { state: "never_run", stale_reasons: [], progress: null, eta_seconds: null, last_run: null, active_run_id: null, key_count: null, ...overrides };
}

/** What the fake Import block API answers, on top of the pipeline routes. */
export interface ImportAnswers extends PipelineAnswers {
  /** `POST …/imports/preview` ({@link preview} by default). */
  preview?: (request: FakeRequest) => unknown;
  /** The tasks of project "demo" (one task `t1` by default). */
  tasks?: Task[];
  /** The runs of the block (one {@link importRun} by default). */
  runs?: RunRow[];
  /** `GET /tasks/{id}`, before the tasks are looked up (a Response stands for a failure). */
  task?: (id: string) => unknown;
}

/**
 * Installs a fake API for the Import block screen: the preview, the tasks and their items, the block's runs and every
 * pipeline route.
 * @param answers - What the routes answer.
 */
export function installImportApi(answers: ImportAnswers = {}): void {
  const tasks = answers.tasks ?? [task()];
  const pipeline = pipelineHandler({ files: { runs: () => runPage(answers.runs ?? [importRun()]) }, ...answers });
  installFakeApi((request) => {
    const path = request.url.pathname;
    if (path.endsWith("/imports/preview")) {
      return answers.preview?.(request) ?? preview();
    }
    if (path === "/api/v1/projects/demo/tasks") {
      return paged(tasks);
    }
    if (path.endsWith("/items")) {
      return paged([item({ task_id: path.split("/")[4] ?? "" })]);
    }
    const one = /^\/api\/v1\/tasks\/([^/]+)$/.exec(path);
    if (one !== null) {
      const id = one[1] ?? "";
      return answers.task?.(id) ?? tasks.find((entry) => entry.id === id) ?? envelope(404, "task_not_found");
    }
    return pipeline(request);
  });
}
