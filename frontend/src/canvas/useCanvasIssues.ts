/**
 * Live validation of the canvas (screen spec §7.1): after 500 ms without an edit the document is sent to
 * `POST /projects/{pid}/pipeline/validate`, and its graph issues join the run warnings the canvas finds itself.
 * Adapted from the workflow editor's live validation (`inference-graph/useGraphEditor.ts`).
 */
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { validatePipeline, type PipelineBlockType, type PipelineDocument, type PipelineIssue } from "../pipeline/pipelineApi";
import { graphIssues, runWarnings, type CanvasIssue } from "./canvasIssues";
import type { CanvasGraph } from "./canvasGraph";

/** Quiet time after the last edit before the canvas is validated, in ms. */
export const VALIDATE_DELAY_MS = 500;

/** The entries of the validation strip. */
export interface CanvasIssues {
  /** Graph issues (a save is refused) first, then run warnings. */
  issues: CanvasIssue[];
  errors: number;
  warnings: number;
}

/**
 * Keeps the graph issues of the latest document from the validate endpoint. An answer for an older document is
 * dropped; a failed request keeps the last answer. A canvas without blocks has none and is not sent.
 * @param projectId - The project.
 * @param document - The document being edited.
 * @returns The graph issues of the server.
 */
function useServerIssues(projectId: string, document: PipelineDocument): PipelineIssue[] {
  const [found, setFound] = useState<{ document: PipelineDocument; issues: PipelineIssue[] } | null>(null);
  useEffect(() => {
    if (document.nodes.length === 0) {
      return undefined;
    }
    let current = true;
    const timer = window.setTimeout(() => {
      validatePipeline(projectId, document)
        .then((check) => current && setFound({ document, issues: check.issues }))
        .catch(() => undefined);
    }, VALIDATE_DELAY_MS);
    return () => {
      current = false;
      window.clearTimeout(timer);
    };
  }, [projectId, document]);
  return document.nodes.length === 0 || found === null ? [] : found.issues;
}

/**
 * Gives the entries of the validation strip for the document being edited.
 * @param projectId - The project.
 * @param document - The document.
 * @param catalogue - The block catalogue.
 * @param graph - The canvas graph of the document.
 * @returns The issues and their counts.
 */
export function useCanvasIssues(projectId: string, document: PipelineDocument, catalogue: readonly PipelineBlockType[], graph: CanvasGraph): CanvasIssues {
  const { t } = useTranslation();
  const server = useServerIssues(projectId, document);
  return useMemo(() => {
    const errors = graphIssues(server, graph, t);
    const warnings = runWarnings(document, catalogue, graph, t);
    return { issues: [...errors, ...warnings], errors: errors.length, warnings: warnings.length };
  }, [server, graph, document, catalogue, t]);
}
