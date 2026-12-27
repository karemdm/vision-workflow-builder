/**
 * Run and Open from a canvas (screen spec project-canvas §7.3 and §7.4, decision Q1): every run points to a saved
 * canvas version, so Run and Open first save unsaved changes as a new canvas version, with no dialog, and only then
 * start the run (`POST …/pipeline/runs`) or open the block. When the changes cannot be saved (the graph has issues, a
 * newer canvas was saved meanwhile), nothing runs and the reason says so. A refused run keeps the server's reason for
 * the run controls (`runRefusals.ts`).
 *
 * The hook belongs above the editor that asks for runs: saving opens the new version, which mounts a new editor, and
 * the run and its refusal must outlive that.
 */
import { useRef } from "react";
import { useMutation, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { useToast } from "../common/ui/ToastContext";
import { justSaved } from "../graph/state/saveDialogParam";
import type { PipelineDocument } from "./pipelineApi";
import { startPipelineRun, type PipelineRun, type StartRunBody } from "./pipelineRunApi";
import { pipelineVersions } from "./pipelineVersions";
import { RunStepError } from "./runRefusals";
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

/** One request of the run controls: a run, or opening a block's screen. */
export type RunRequest = { canvas: RunCanvas } & ({ kind: "run"; target: RunTarget } | { kind: "open"; blockId: string; go: (blockId: string) => void });

/** What a request gave: the canvas version it used and, for a run, the started pipeline run. */
interface RunResult {
  version: number;
  run: PipelineRun | null;
}

/** The run controls' actions and state. */
export interface RunActions {
  /** Saves unsaved changes, then runs. */
  run: (target: RunTarget, canvas: RunCanvas) => void;
  /** Saves unsaved changes, then opens a block's screen with `go`. */
  open: (blockId: string, canvas: RunCanvas, go: (blockId: string) => void) => void;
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
 * @returns The body.
 */
export function runBody(version: number, target: RunTarget): StartRunBody {
  return target.scope === "all" || target.blockId === undefined
    ? { version_number: version, scope: "all", dry_run: false }
    : { version_number: version, scope: target.scope, root_block_id: target.blockId, dry_run: false };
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
 * Drives Run and Open for a project's canvas: save unsaved changes as a canvas version ("Saved as canvas v4 before
 * running."), then start the run ("Pipeline run started: 2 blocks.") and refresh the block states, or open the block.
 * @param projectId - The project.
 * @returns The actions, whether one is starting, and the last failure.
 */
export function useRunActions(projectId: string): RunActions {
  const { t } = useTranslation();
  const { showToast } = useToast();
  const client = useQueryClient();
  // Set at once, so a second Run in the same frame (before `isPending` renders) does not save or run twice.
  const starting = useRef(false);
  const mutation = useMutation<RunResult, Error, RunRequest>({
    mutationKey: pipelineKeys.run(projectId),
    mutationFn: async (request) => {
      const saying = request.kind === "run" ? "canvas.run.autoSaved" : "canvas.run.autoSavedOpen";
      const version = await savedVersion(client, projectId, request.canvas, (number) => showToast(t(saying, { number }), "success"));
      if (request.kind === "open") {
        return { version, run: null };
      }
      const run = await startPipelineRun(projectId, runBody(version, request.target)).catch((error: unknown) => {
        throw new RunStepError("run", error);
      });
      return { version, run };
    },
    onSuccess: ({ run }, request) => {
      if (request.kind === "open") {
        request.go(request.blockId);
        return;
      }
      void client.invalidateQueries({ queryKey: pipelineKeys.state(projectId) });
      const count = run?.plan.filter((block) => block.will_run).length ?? 0;
      showToast(count === 0 ? t("canvas.run.nothing") : t("canvas.run.started", { count }), count === 0 ? "info" : "success");
    },
    onSettled: () => {
      starting.current = false;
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
    open: (blockId, canvas, go) => send({ kind: "open", blockId, canvas, go }),
    busy: isPending,
    failure: error,
    dismiss: reset,
  };
}
