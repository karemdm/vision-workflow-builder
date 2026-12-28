import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { cancelActivity, isFinalStatus, type Activity } from "../../activity/activityApi";
import { getActivity } from "../../data/dataApi";
import { browserStorage } from "../../storage/browserStorage";
import type { WorkflowDocument } from "../workflowApi";
import { readLastSample, writeLastSample, type SampleItem } from "./lastSample";
import { testPhase, type TestPhase } from "./sampleSteps";
import { getSampleResult, startSampleTest, type SampleResult } from "./sampleTestApi";

/** How often the test activity is read while it runs. */
export const TEST_POLL_MS = 1000;

/** Query keys of the test on a sample. */
export const sampleKeys = {
  /**
   * Key of a test activity.
   * @param id - The activity.
   * @returns The key.
   */
  activity: (id: string) => ["workflow", "sampleTest", id] as const,
  /**
   * Key of the tested item's result.
   * @param id - The activity.
   * @param itemId - The item.
   * @returns The key.
   */
  result: (id: string, itemId: string) => ["workflow", "sampleTest", id, "result", itemId] as const,
};

/** A started test: the activity, the item and the document it runs. */
interface StartedTest {
  activityId: string;
  item: SampleItem;
  document: WorkflowDocument;
}

/** What {@link useSampleTest} gives the strip. */
export interface SampleTest {
  /** The item the next test runs on (the last one used in this project), or null before one is picked. */
  item: SampleItem | null;
  /** Chooses the item (remembered per project). */
  pick: (item: SampleItem) => void;
  phase: TestPhase;
  activity: Activity | undefined;
  result: SampleResult | undefined;
  /** Why the start was refused, when it was. */
  startError: unknown;
  /** The item and the document of the shown test, null before the first one. */
  tested: { item: SampleItem; document: WorkflowDocument } | null;
  /** Runs the document on the item. */
  run: (document: WorkflowDocument) => void;
  /** Asks to stop the running test. */
  cancel: () => void;
}

/**
 * Drops what the editor alone uses (positions, labels), so moving a block does not make a test out of date.
 * @param document - A workflow document.
 * @returns Its runnable part as text.
 */
export function runnableText(document: WorkflowDocument): string {
  const nodes = document.nodes.map((node) => ({ id: node.id, block: node.block, params: node.params, class_set: node.class_set }));
  return JSON.stringify({ nodes, edges: document.edges });
}

/**
 * Follows the test activity: read every second until it is final.
 * @param id - The activity, or null before a test.
 * @returns The query.
 */
function useTestActivity(id: string | null) {
  return useQuery<Activity>({
    queryKey: sampleKeys.activity(id ?? ""),
    queryFn: () => getActivity(id ?? ""),
    enabled: id !== null,
    refetchInterval: (query) => {
      const status = query.state.data?.status;
      return query.state.status === "error" || (status !== undefined && isFinalStatus(status)) ? false : TEST_POLL_MS;
    },
    staleTime: 0,
  });
}

/**
 * The test on a sample of the editor (screen spec §3.10, §6.3): the picked item, the start request, the activity that
 * runs it (interactive priority, followed every second) and, once done, the item's result with its trace.
 * @param projectId - The project.
 * @param base - The saved version the draft started from, or null.
 * @returns The test state and its actions.
 */
export function useSampleTest(projectId: string, base: number | null): SampleTest {
  const queryClient = useQueryClient();
  const [item, setItem] = useState<SampleItem | null>(() => readLastSample(browserStorage(), projectId));
  const [started, setStarted] = useState<StartedTest | null>(null);
  const start = useMutation({
    mutationFn: ({ document, sample }: { document: WorkflowDocument; sample: SampleItem }) =>
      startSampleTest(projectId, { document, item_id: sample.id, base_number: base }),
    onSuccess: (activity, { document, sample }) => {
      queryClient.setQueryData(sampleKeys.activity(activity.id), activity);
      setStarted({ activityId: activity.id, item: sample, document });
    },
  });
  const activity = useTestActivity(started?.activityId ?? null).data;
  const done = activity?.status === "done" && started !== null;
  const result = useQuery<SampleResult>({
    queryKey: sampleKeys.result(started?.activityId ?? "", started?.item.id ?? ""),
    queryFn: () => getSampleResult(started?.activityId ?? "", started?.item.id ?? ""),
    enabled: done,
    staleTime: Infinity,
  }).data;
  const pick = (next: SampleItem): void => {
    setItem(next);
    writeLastSample(browserStorage(), projectId, next);
  };
  const run = (document: WorkflowDocument): void => {
    if (item !== null) {
      start.mutate({ document, sample: item });
    }
  };
  const cancel = (): void => {
    if (started !== null) {
      void cancelActivity(started.activityId).then((next) => queryClient.setQueryData(sampleKeys.activity(next.id), next));
    }
  };
  const phase = testPhase({ starting: start.isPending, startFailed: start.isError, activity: started === null ? undefined : activity, result: done ? result : undefined });
  const tested = started === null ? null : { item: started.item, document: started.document };
  return { item, pick, phase, activity, result: done ? result : undefined, startError: start.error, tested, run, cancel };
}
