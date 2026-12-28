/**
 * The Import block's screens (stage-data.md §5.0), loaded lazily by `blocks/_registry.ts`: the Import tab (its
 * parameters, preview and Import button), the tasks and images it created, and the frame's Runs and files. The route
 * lands on Import until the block has run, then on Tasks.
 */
import type { BlockUi } from "../_registry";
import "./importBlock.css";
import { ImportImagesTab } from "./ImportImagesTab";
import { importLanding } from "./importPaths";
import { ImportParameters, ImportTab } from "./ImportTab";
import { ImportTasksTab } from "./ImportTasksTab";

/** The Import block UI. */
const importBlockUi: BlockUi = {
  tabs: [
    { id: "import", labelKey: "blocks.import.tabs.import" },
    { id: "tasks", labelKey: "blocks.import.tabs.tasks" },
    { id: "images", labelKey: "blocks.import.tabs.images" },
  ],
  defaultView: "import",
  landing: importLanding,
  Results: ImportTasksTab,
  Parameters: ImportParameters,
  work: { import: ImportTab, tasks: ImportTasksTab, images: ImportImagesTab },
  ownParameters: true,
  runsColumns: [],
};

export default importBlockUi;
