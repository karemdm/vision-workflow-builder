/**
 * Run and Open from a canvas (screen spec project-canvas §7.3 and §7.4, decision Q1): every run points to a saved
 * canvas version, so Run and Open first save unsaved changes as a new canvas version, with no dialog, and only then
 * start the run (`POST …/pipeline/runs`) or open the block. Run pipeline and Run from here first ask for the plan
 * (a dry run) and show it in the plan preview; the run starts from there with the unticked blocks skipped. When the
 * changes cannot be saved (the graph has issues, a newer canvas was saved meanwhile), nothing runs and the reason says
 * so. A refused plan or run keeps the server's reason for the run controls (`runRefusals.ts`).
 *
 * The hook belongs above the editor that asks for runs: saving opens the new version, which mounts a new editor, and
 * the run and its refusal must outlive that.
 */
import { useRef, useState } from "react";
import { useMutation, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { useToast } from "../common/ui/ToastContext";
import { justSaved } from "../graph/state/saveDialogParam";
import type { PipelineDocument } from "./pipelineApi";
import { previewPipelineRun, startPipelineRun, type PipelineRun, type PlanBlock, type StartRunBody } from "./pipelineRunApi";
import { pipelineVersions } from "./pipelineVersions";
import { RunStepError } from "./runRefusals";
import { runningBlocks, type PlanLink } from "./runPlan";
import { pipelineKeys } from "./usePipeline";

/** What the person asked for: run the pipeline, one block, or a block and what follows it. */
export interface RunTarget {
  scope: "all" | "block" | "from";
  /** The block a `block` or `from` run starts at. */
  blockId?: string;
}

/** The canvas at the moment Run or Open is asked for. */
export interface RunCanvas {
  document: PipelineDocument;
  /** Whether it has changes that no saved version holds. */
  dirty: boolean;
  /** The open version, or null when the project has no saved canvas yet. */
  base: number | null;
  /** The version the changes started from, sent as the base of the save. */
  startedFrom: () => number | null;
  /** Removes the local draft once the changes are saved. */
  clear: () => void;
}

/** The plan of a run waiting in the plan preview for Run or Cancel. */
export interface RunPreview {
  target: RunTarget;
  /** The saved canvas version the plan is for. */
  version: number;
  plan: PlanBlock[];
  /** The links of that canvas, to skip the blocks after an unticked one. */
  links: PlanLink[];
}

/**
 * One request of the run controls: a run (saving first), opening a block's screen (saving first), or starting the run
 * of a previewed plan with its unticked blocks skipped.
 */
export type RunRequest =
  | { kind: "run"; canvas: RunCanvas; target: RunTarget }
  | { kind: "open"; canvas: RunCanvas; blockId: string; go: (blockId: string) => void; silent: boolean }
  | { kind: "start"; preview: RunPreview; skip: string[] };

/** What a request gave: the started pipeline run, or the plan to preview. */
interface RunResult {
  run: PipelineRun | null;
  preview: RunPreview | null;
}

/** The run controls' actions and state. */
export interface RunActions {
  /** Saves unsaved changes, then runs a block, or shows the plan of a pipeline or from-here run. */
  run: (target: RunTarget, canvas: RunCanvas) => void;
  /** The plan waiting for Run or Cancel, or null. */
  preview: RunPreview | null;
  /** Starts the previewed run, skipping the given blocks. */
  confirm: (skip: string[]) => void;
  /** Closes the plan preview without running. */
  cancel: () => void;
  /** Saves unsaved changes, then opens a block's screen with `go`; `silent` leaves out the "Saved as canvas vN" toast. */
  open: (blockId: string, canvas: RunCanvas, go: (blockId: string) => void, silent?: boolean) => void;
  /** Whether a save or a run is being started. */
  busy: boolean;
  /** Why the last request did not start (a {@link RunStepError}), or null. */
  failure: Error | null;
  /** Forgets that failure. */
  dismiss: () => void;
}

/**
 * The body of a run of the saved canvas.
 * @param version - The saved canvas version.
 * @param target - What to run.
 * @param skip - The blocks unticked in the plan preview.
 * @returns The body.
 */
export function runBody(version: number, target: RunTarget, skip: readonly string[] = []): StartRunBody {
  const body: StartRunBody =
    target.scope === "all" || target.blockId === undefined
      ? { version_number: version, scope: "all", dry_run: false }
      : { version_number: version, scope: target.scope, root_block_id: target.blockId, dry_run: false };
  return skip.length === 0 ? body : { ...body, skip_block_ids: [...skip] };
}

/**
 * Whether a run is previewed first: Run pipeline and Run from here are, Run block is not.
 * @param target - What to run.
 * @returns True when the plan preview comes first.
 */
export function previewed(target: RunTarget): boolean {
  return target.scope === "all" || target.scope === "from";
}

/**
 * Runs a block of the saved canvas, or asks for the plan of a previewed run.
 * @param projectId - The project.
 * @param version - The saved canvas version.
 * @param target - What to run.
 * @param canvas - The canvas, for the links of the plan.
 * @returns The started run, or the plan to preview.
 * @throws RunStepError with step `run` when the run or the plan is refused.
 */
async function runOrPlan(projectId: string, version: number, target: RunTarget, canvas: RunCanvas): Promise<RunResult> {
  const body = runBody(version, target);
  try {
    if (!previewed(target)) {
      return { run: await startPipelineRun(projectId, body), preview: null };
    }
    const { blocks } = await previewPipelineRun(projectId, body);
    const links: PlanLink[] = canvas.document.edges.map((edge) => [edge.source.node, edge.target.node]);
    return { run: null, preview: { target, version, plan: blocks, links } };
  } catch (error: unknown) {
    throw new RunStepError("run", error);
  }
}


/**
 * Gives the saved canvas version a request uses, saving the unsaved changes first. The draft is cleared before the
 * new version is cached (which opens it), as a save from the Save dialog does; the editor it mounts takes the focus.
 * @param client - The query client.
 * @param projectId - The project.
 * @param canvas - The canvas.
 * @param onSaved - Says that a new version was saved.
 * @returns The version number.
 * @throws RunStepError with step `save` when the save is refused.
 */
async function savedVersion(client: QueryClient, projectId: string, canvas: RunCanvas, onSaved: (number: number) => void): Promise<number> {
  if (!canvas.dirty && canvas.base !== null) {
    return canvas.base;
  }
  const saved = await pipelineVersions.save(projectId, { document: canvas.document, baseNumber: canvas.startedFrom(), note: null }).catch((error: unknown) => {
    throw new RunStepError("save", error);
  });
  canvas.clear();
  if (saved.created) {
    justSaved.set(pipelineVersions.draftKey(projectId), saved.version.number);
    onSaved(saved.version.number);
  }
  pipelineVersions.cacheSaved(client, projectId, saved.version);
  return saved.version.number;
}

/**
 * Does one request: saves first for a run or an open, then runs, plans or starts the previewed run.
 * @param client - The query client.
 * @param projectId - The project.
 * @param request - The request.
 * @param onSaved - Says that a new version was saved.
 * @returns What it gave.
 */
async function perform(client: QueryClient, projectId: string, request: RunRequest, onSaved: (request: RunRequest, number: number) => void): Promise<RunResult> {
  if (request.kind === "start") {
    const { version, target } = request.preview;
    const run = await startPipelineRun(projectId, runBody(version, target, request.skip)).catch((error: unknown) => {
      throw new RunStepError("run", error);
    });
    return { run, preview: null };
  }
  const version = await savedVersion(client, projectId, request.canvas, (number) => onSaved(request, number));
  return request.kind === "open" ? { run: null, preview: null } : runOrPlan(projectId, version, request.target, request.canvas);
}

/**
 * Drives Run and Open for a project's canvas: save unsaved changes as a canvas version ("Saved as canvas v4 before
 * running."), then start the run ("Pipeline run started: 2 blocks.") and refresh the block states, or open the block.
 * @param projectId - The project.
 * @returns The actions, whether one is starting, and the last failure.
 */
export function useRunActions(projectId: string): RunActions {
  const { t } = useTranslation();
  const { showToast } = useToast();
  const client = useQueryClient();
  const [preview, setPreview] = useState<RunPreview | null>(null);
  // Set at once, so a second Run in the same frame (before `isPending` renders) does not save or run twice.
  const starting = useRef(false);
  const onSaved = (request: RunRequest, number: number): void => {
    if (request.kind === "open" && request.silent) {
      return;
    }
    showToast(t(request.kind === "open" ? "canvas.run.autoSavedOpen" : "canvas.run.autoSaved", { number }), "success");
  };
  const mutation = useMutation<RunResult, Error, RunRequest>({
    mutationKey: pipelineKeys.run(projectId),
    mutationFn: (request) => perform(client, projectId, request, onSaved),
    onSuccess: ({ run, preview: plan }, request) => {
      if (request.kind === "open") {
        request.go(request.blockId);
        return;
      }
      const count = plan === null ? (run?.plan.filter((block) => block.will_run).length ?? 0) : runningBlocks(plan.plan).length;
      if (plan !== null && count > 0) {
        setPreview(plan);
        return;
      }
      if (run !== null) {
        void client.invalidateQueries({ queryKey: pipelineKeys.state(projectId) });
      }
      showToast(count === 0 ? t("canvas.run.nothing") : t("canvas.run.started", { count }), count === 0 ? "info" : "success");
    },
    onSettled: (_result, _error, request) => {
      starting.current = false;
      if (request.kind === "start") {
        setPreview(null);
      }
    },
  });
  const { mutate, isPending, error, reset } = mutation;
  const send = (request: RunRequest): void => {
    if (!starting.current) {
      starting.current = true;
      mutate(request);
    }
  };
  return {
    run: (target, canvas) => send({ kind: "run", target, canvas }),
    preview,
    confirm: (skip) => {
      if (preview !== null) {
        send({ kind: "start", preview, skip });
      }
    },
    cancel: () => setPreview(null),
    open: (blockId, canvas, go, silent = false) => send({ kind: "open", blockId, canvas, go, silent }),
    busy: isPending,
    failure: error,
    dismiss: reset,
  };
}
