/**
 * The Images tab of the Import block screen (stage-data.md §5.2, slice 1): the images of one task this block created,
 * in the Data page's task picker and item grid (`data/TaskImages`).
 */
import type { ReactNode } from "react";
import { TaskImages } from "../../data/TaskImages";
import { useBlockState } from "../../pipeline/usePipeline";
import type { ResultsProps } from "../_registry";
import { useBlockTasks } from "./blockTasks";
import { ImportProgress } from "./ImportProgress";
import { hasRun } from "./importPaths";
import { TasksFallback } from "./ImportTasksTab";

/**
 * The images this Import block brought in, one task at a time.
 * @param props - The project and the block.
 * @returns The tab.
 */
export function ImportImagesTab({ projectId, blockId }: ResultsProps): ReactNode {
  const entry = useBlockState(projectId, blockId).data;
  const tasks = useBlockTasks(projectId, blockId);
  return (
    <div className="import-tab">
      <ImportProgress projectId={projectId} blockId={blockId} entry={entry} />
      <TasksFallback projectId={projectId} blockId={blockId} tasks={tasks} ran={hasRun(entry)} />
      {tasks.status === "ready" && <TaskImages tasks={tasks.tasks} />}
    </div>
  );
}
