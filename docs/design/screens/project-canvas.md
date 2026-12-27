# Screen spec — Project canvas (the pipeline map)

Status: **draft for review** (issue #172, pipeline redesign M0). Prepared with AI assistance; every decision
here needs human review before it becomes binding. It refines [10-project-pipeline.md](../10-project-pipeline.md)
§3.18, §5, §6.3 and §7.2–7.4 and decisions 1, 3, 7, 11, 12, 16, 18 and 19. The canvas **reuses today's workflow
editor** ([workflow-editor.md](workflow-editor.md)): everything that spec says about the React Flow canvas,
palette, quick add, connect list, inspector form, local draft, leave guard, validation, save, save conflict,
undo, Tidy up, URL state, list view and accessibility holds here unless this spec says otherwise. Only the
differences are written below.

Route: `/p/:pid/canvas` (`/p/:pid` redirects there; Q2). Each block opens its own full screen at
`/p/:pid/blocks/:bid/:tab` (decision 16; route map in [12-ui-conventions.md](../12-ui-conventions.md) §5).

## 0. Consolidation (2026-12-26)

After three rounds of panel review the pipeline spec was consolidated ([10](../10-project-pipeline.md) §0 decisions 22–29, [11](../11-delivery-plan.md), [12](../12-ui-conventions.md)). Where this spec disagrees with the points below, the points below win; the main contradictions are also fixed in place.

- **Route** `/p/:pid/canvas`; `/p/:pid` redirects there ([12](../12-ui-conventions.md) §5).
- **Run and Open save a valid draft** as a new canvas version first; there is no "Save and run" dialog and no
  "Save the canvas first" wall. An invalid draft cannot run and shows its issues.
- **Palette:** Data (Import, Select items), Curation (Quality, Duplicates, Outliers, Label check, Review images),
  Labelling (Annotate), Inference (Predict), Datasets (Split), Models (Train, Evaluate). No Learning category:
  class balance, "Most useful first", Export dataset and Export model are **buttons on block screens**
  (decision 25), listed as action rows in the block's runs.
- **Train is one tile** that asks the type when dropped, Foundation preselected (decisions 9, 22).
- **Next chips:** one suggested block plus **More…**, only on the selected block.
- **Right panel:** *Parameters* (a summary; full editing on the block screen, which saves a canvas version) and
  *Last run*.
- **Empty canvas** shows the first-run cards ([first-run.md](first-run.md), decision 24); never a template.
- **Plan preview** before Run pipeline and Run from here ([10](../10-project-pipeline.md) §5.1).
- **States** add *Waiting for blocks before it* and *Waiting for you*; human blocks marked done stay done on Run pipeline (10 §5.3).
- The **measure set** is a project resource, not a node.
- **Minimap and level-of-detail nodes** ship in slice 3, the minimap from 12 blocks ([12](../12-ui-conventions.md) §2).
- pt block names follow [12](../12-ui-conventions.md) §1.2 (decision 28).

## 1. What exists today

Read from `main` (2026-12-26).

| Piece | Today | Fate |
|---|---|---|
| Workflow editor | `frontend/src/workflow/`: `WorkflowCanvas.tsx`, `BlockNode.tsx`, `NodePort.tsx`, `BlockPalette.tsx`, `QuickAdd.tsx`, `ConnectDialog.tsx`, `GraphListView.tsx`, `inspector/`, `EditorToolbar.tsx`, `EditorPanels.tsx`, `SaveDialogs.tsx`, `ShortcutsDialog.tsx`, `ZoomControls.tsx`, `editHistory.ts`, `tidyLayout.ts` (dagre), `useViewInUrl.ts`, `useWorkflowDraft.ts`, `placement.ts` | Shared layer moves to `frontend/src/graph/` (M1, 10-project-pipeline §9.3); the canvas is a second user of it, the item-graph editor (Predict's inside) the first |
| Block catalogue | `GET /api/v1/blocks` (item-level blocks: ref, category, ports, params JSON Schema, i18n keys) | A second catalogue `GET /api/v1/blocks/pipeline` (M2 item 9) feeds the palette |
| Versions | `workflow_versions` with save, list, latest, validate, `409 workflow_version_conflict` | Mirrored as `pipeline_versions` (M2 item 10), same flows |
| Running | `workflow.run` activity over items; `POST …/workflow/test` for one item | Block runs as activities with `after` dependencies (M2 items 11–13) |
| Overview page | placeholder that states false facts (audit G2, #148) | Retired; the canvas is the project's first screen and its empty inspector shows the project summary (§4.5) |
| Stage sidebar | Overview, Workflow, Data, Label, Train, Results, Models, Deploy (D9) | Canvas, Data, Models, Activity, Settings (10-project-pipeline §8) |

## 2. Goals and personas

**Goal**: compose the order of the project's stages by dragging and linking task blocks, see at a glance what
each stage holds and whether it is up to date, run one block, a block and what follows, or everything, and open
the stage's own screen to do the real work there. The canvas is the map; the stage screen is the place to work.

| Persona | Need | Design answer |
|---|---|---|
| Newcomer | Not a blank page; know what comes next; never a fixed path forced on them | Empty canvas with **Add Import**; on a selected block, **Next** chips with the valid follow-ups (suggestions, never templates); every state in words; messages say what to do |
| Expert | Branches for experiments, fast edits, run exactly what is needed | Quick add (`/`), Add after, multi-select, **Run from here** on a selection, staleness so "Run pipeline" skips up-to-date blocks, list view, URL state |
| ML engineer | Reproducible runs, know why a block is stale, free disk | Saved pipeline versions; stale reason in the results panel; input / output / tmp sizes with **Clear temporary files** and **Remove** |
| Annotator or reviewer (human blocks) | Find the work waiting | A person badge and "84 to review" on the node; **Open** goes straight to the stage screen |
| Keyboard / screen-reader user | Same power | The editor's list view and keyboard model; run controls in the toolbar and in each list item; calm announcements |

Not goals: the stage screens themselves (#173), the item-graph editor inside Predict (today's editor), a loop
block (decision 19: retraining re-runs the path), templates of any kind (decision 1).

## 3. Patterns mirrored from CL, activelabel and other tools

Neither source repo has a canvas: both have a **fixed sequence of steps** (activelabel `cv/project/stepper.js`:
seven steps in three groups; CL sidebar sections Overview, Data, Label, Models, Evaluate in
`shell/routes.js`). The canvas replaces that sequence (decision 1). What we keep from them is how a stage
**looks and behaves**, now on a node.

| Pattern | Source (repo: file) | What we take | Deviation and why |
|---|---|---|---|
| A step shows its **state by its ring and icon** ("filled ring when done, amber ring with a dot for attention, a pulse when busy, never a number inside"), plus **a short number** next to it | activelabel `cv/project/stepper.js` (`STEP_ICONS`, step counts in `step_counts.js`) | Node state chip = icon + word; one **key count** line per node | The word is always written (colour and ring alone fail 1.4.1) |
| A step that cannot work yet shows **a card that says what it still needs**, with the action | activelabel `stepper.js` + `shell/widgets.js` `blockedState` | `input_not_ready` and other run refusals say what is missing and offer the fix ("Run Import first" **Run Import**) | — |
| One **next step** computed by a fixed rule ("Continue: <step>"), and a getting-started checklist while the project is new | CL `components/project-summary.js`; activelabel `cv/project/overview.js`, `overview_checklist.js` | The empty canvas says "Start with Import"; a selected block offers **Next** chips from the catalogue's valid follow-ups | Several chips, not one: the order is the user's (decision 7) |
| The project's **activity strip** (running and finished jobs) under the page | activelabel `pages/project_jobs.js` | The bottom **Runs** strip lists the activities of the current pipeline run | — |
| Activity rows: what and which step, state and time, progress, time left, **Cancel** | CL `shell/activity.js`, `pages/activity.js`; activelabel `shell/queue_indicator.js` | Same row in the strip and on the node (progress, ETA) | Rows are named by block title, never by kind (#149) |
| **Time estimate** from earlier runs, an upper bound, never a fixed number | CL `shell/train-estimate.js` | "about 40 min (from 2 earlier runs)" on Train, Predict and Evaluate nodes while queued | Shown only when an earlier run exists |
| Clears **ask first and are refused while an activity runs**; caches rebuilt when needed | CL `components/storage-card.js` | Clear temporary files and Remove follow it | Per run and per block, not only per workspace |
| Remove the **checkpoints of runs not saved as a model**, delete **old runs** by age, sizes by category | activelabel `cv/project/storage.js` | "Clear temporary files of older runs" on a block; sizes for input / output / tmp | — |
| **What goes with it** before removing | CL `components/delete-impact.js`; activelabel `images/delete-impact` | Remove output lists its dependents (model versions used by Predict, dataset versions used by Train) | — |
| **Current version** badge on models; manual promotion | CL `ml/versions/`; activelabel models step | Train node key count "m7 current · mAP50 0.71 ± 0.03" | — |
| Command palette with the **page's own actions** | CL `shell/palette.js` | Ctrl/⌘+K lists Run pipeline, Run block, Open, Add block on this screen | — |
| Other tools (public docs, not re-read for this spec) | Dataiku Flow "Build: only this / downstream / required upstream" ([docs](https://doc.dataiku.com/dss/latest/flow/building-datasets.html)); Dagster asset graph "Materialize", stale and up-to-date markers ([docs](https://docs.dagster.io/guides/build/assets)); KNIME node status under each node (not configured, configured, executed); Roboflow Workflows and Node-RED as in workflow-editor §12 | Run block = "build only this", Run from here = "build downstream"; a visible stale marker with the reason; the state under the node in words | KNIME's traffic-light colours alone are avoided |

## 4. Layout

Decision 16: the canvas only composes the order. Each block has three things on this screen: its node, its
**Settings** (inspector) and its **Results** (last run, history, sizes, remove buttons). Its data lives in its own
screen, reached with **Open**.

### 4.1 Desktop ≥ 1440 px

Focused layout from the audits (E1 and the 1024–1279 band, #147): the app sidebar is collapsed to icons on this
route, the page title and the toolbar share **one bar**, palette and right panel collapse and are remembered,
and **Full screen** hides the app chrome.

```
┌ Top bar ─────────────────────────────────────────────────────────────── [⌘K] [Activity 2] [☰] ┐
├──┬─────────────────────────────────────────────────────────────────────────────────────────────┤
│▣ │ Street scenes ▾  · Canvas   [v12 ▾] ● Unsaved · ⚠ 1   ↶ ↷ ⊞ ⤢   [Save version]             │ one bar
│◫ │                       ◌ Run 31: 2 running · 1 waiting for people  [Cancel run] [▶ Run pipeline]│
│⚙ ├──────────┬────────────────────────────────────────────────────────────┬────────────────────┤
│  │ BLOCKS   │                                                            │ [Settings][Results]│
│  │ [Search /]│  ┌──────────────┐   ┌──────────────┐   ┌──────────────┐  │ Train 2            │
│  │ Data     │  │▣ Import: site A│●─▶│◇ Quality      │◆─▶│👤 Review      │  │ Train · foundation │
│  │  Import  │  │✓ Up to date    │ ┌▶│✓ Up to date   │ ┌▶│👤 Waiting     │  │ ✓ Up to date       │
│  │  Select… │  │1,240 img·2 tasks│ │ │31 flagged     │ │ │84 to review   │  │ [Open ↗] [Run ▾]   │
│  │ Curation │  └──────────────┘  │ └──────────────┘  │ └──────────────┘  │ ─────────────────  │
│  │  Quality │  ┌──────────────┐  │ ┌──────────────┐  │        │          │ Last run #4        │
│  │  Dupl…   │  │▣ Import: site B│●┴▶│◇ Duplicates   │◆─┘        ▼          │ 25 Dec 14:02 · 38m │
│  │ Labelling│  │↻ Needs a run   │   │◌ Running 42 % │   ┌──────────────┐  │ Input   0.2 MB     │
│  │  Annotate│  │+300 new images │   │ETA 3 min      │   │✎ Annotate    │  │ Output  1.9 GB     │
│  │ Inference│  └──────────────┘    └──────────────┘   │– Never run    │  │ Temp.   6.1 GB     │
│  │ Datasets │       Next: [Annotate] [More…]                              │  [Clear temporary  │
│  │ Models   │                                                            │   files]  Remove ▾ │
│  │          │                                          [−] 85 % [+] [Fit]│ History (4) ▸      │
│  │ 240 px   ├────────────────────────────────────────────────────────────┴────────────────────┤
│  │          │ Run 31 · started 14:02 by you · Import B ✓ · Duplicates ◌ 42 % · Review 👤 · Train ○ │ runs strip
└──┴──────────┴──────────────────────────────────────────────────────────────────────────────────┘
```

- **One bar** (48 px): project switcher (`Street scenes ▾`, #168) · "Canvas" · version picker · save status ·
  issues count · undo/redo · Tidy up · Full screen · **Save version**; second row right: pipeline-run status text,
  **Cancel run** (only while a run is active), **Run pipeline** (primary). Fit and zoom live only in the floating
  canvas control (one set, audit E4). Run block and Run from here are in the right panel and the node menu (§6).
- **Palette** (`--palette-w` 240 px, collapsible to a 44 px rail): categories Data, Curation,
  Labelling, Inference, Datasets, Models (no Learning category: small functions are buttons, decision 25), each row icon + name + one plain sentence on **two
  lines** (audit I3), search over names, sentences and port kinds. Only blocks registered by
  `GET /blocks/pipeline` are listed; nothing "coming soon" (#148).
- **Canvas**: React Flow as in the editor; zoom 25–200 %; dagre Tidy up left to right; branches are just
  several links from one output (decision 18).
- **Right panel** (`--inspector-w` 360 px, collapsible): tabs **Settings** and **Results** for the selected block
  (§6); the project summary when nothing is selected (§4.5). Header: block title, "type · key param" line, state
  chip, **Open ↗** (secondary) and **Run ▾** (split button: Run block · Run from here).
- **Runs strip** (40 px, expands to 200 px): the current or last pipeline run as a horizontal list of its block
  runs in planned order, each "title + icon + word + %", a link to select the node; **Show all runs** opens the
  run history of the pipeline (paged). It replaces the editor's bottom panel; Issues move to a popover from the
  "⚠ 1" counter in the bar (as the editor's issues list, same "Show me").

### 4.2 Desktop 1024–1439 px

The 1024–1279 band was the worst case in the second opinion (canvas ~335 px). Here: palette starts as the
**rail**; the right panel opens as an **overlay drawer** over the canvas (it does not push it) when a block is
selected and closes with Esc or the ×; the runs strip starts collapsed to one line. Canvas width at 1280 px:
1280 − 56 (sidebar rail) − 44 (palette rail) = 1180 px; at 1024 px: 924 px.

### 4.3 Tablet (640–1023 px)

As workflow-editor §2.2: palette as left drawer (**+ Add block**), right panel as right drawer opened by selecting
a block, runs strip as a bottom sheet; the bar wraps to two rows (Run pipeline stays visible, the rest in **⋯
More**). Tap a port → compatible targets list (main way to connect on touch). Run controls and Open work fully.

### 4.4 Phone (≤ 639 px): read-only list with run controls

The list view (§8.3) read-only for the graph, but **runs work** (10-project-pipeline §7.4):

```
┌──────────────────────────────┐
│ Street scenes · v12 ▾        │
│ ⓘ Open on a larger screen to │
│   change the blocks.         │
│ [▶ Run pipeline]             │
├──────────────────────────────┤
│ 1 Import: site A  ✓ Up to date│
│   1,240 images · 2 tasks  ⋯  │
│ 2 Import: site B  ↻ Needs run │
│   +300 new images         ⋯  │
│ 3 Duplicates   ◌ Running 42 % │
│ 4 Review   👤 84 to review    │
│   [Open]                     │
└──────────────────────────────┘
```

Each row's `⋯` menu: Open, Run block, Run from here, Cancel, Results (a full-screen sheet with sizes and Clear
temporary files). The Review grid opens on a phone; the annotator does not (stage spec #173).

### 4.5 Nothing selected: project summary

The right panel without a selection shows (replaces the Overview page): project name and types, items / tasks /
labelled share, the pipeline state word, the last pipeline run with its result, the project's disk use split into
inputs / outputs / temporary files with **Clear temporary files of all blocks** (asks), and two tips ("`/` adds a
block", "`?` shows the shortcuts"; audit I4).

## 5. Node anatomy and states

Fixed width `--node-w` 240 px, as the editor's node, with dataset-level content:

```
┌──────────────────────────────────────────┐
│ ▣ Train 2                         ⚠ 1    │ title (unique default, §5.3), issue badge
│ Train · foundation · detection · OWLv2   │ type · key params (from the manifest's summary fields)
├──────────────────────────────────────────┤
│ ● items                       model ▲    │ ports, names always written
│ ▲ model (current of Train 1) ┄┄          │ dotted when bound to "current version of block X"
├──────────────────────────────────────────┤
│ ✓ Up to date                     38 min  │ state chip (icon + word), duration or ETA
│ m7 current · mAP50 0.71 ± 0.03           │ one key count line
└──────────────────────────────────────────┘
          Next: [Evaluate] [More…]     ← only on the selected block: one suggestion plus More… (Q4)
```

### 5.1 States (never by colour alone)

Each state has an icon, a word and a border style; the border style alone also differs, so the state reads in
greyscale and high contrast. Icons come from the one `StatusBadge` map (#155), shared with the Home rows.

| State | Icon + word | Border | Key line / extra |
|---|---|---|---|
| Never run | – Never run | default 1 px | what it will make ("Makes a dataset version") |
| Up to date | ✓ Up to date | `--success` 2 px solid | its key count |
| Stale | ↻ Needs a run | `--warning` 2 px dashed | the reason, short ("+300 new images", "settings changed", "Import A ran again") |
| Queued | ○ Queued | `--info` 2 px dotted | position and ETA ("2nd in the GPU queue · about 40 min") |
| Running | ◌ Running 42 % | `--accent` 2 px solid + progress bar 3 px at the bottom | ETA; the icon spins only without reduced motion |
| Waiting for people | 👤 Waiting for people | `--info` 2 px solid | remaining work ("84 to review", "3 jobs left") + **Open** |
| Failed | ✕ Failed | `--danger` 2 px solid | the message, one line; **Retry** in the panel |
| Cancelled | ⊘ Cancelled | default dashed | what was kept ("612 of 1,240 done, can resume") |
| Output removed | ▢ Output removed | dotted, 60 % opacity title row | "Run it again to rebuild" |
| Not run in this run | – Not run | dotted | "after Duplicates failed" (downstream of a failure) |
| Invalid (draft) | ⚠ {n} issues badge (combines with any state) | issue ring on the port or node | as the editor (§3.7 there) |

Read-time thresholds (Quality, Duplicates bands) never turn a block stale (10-project-pipeline §5.2); the
panel says "Thresholds apply when read: changing them does not need a run."

### 5.2 Ports and links

Dataset-level kinds (10-project-pipeline §2.2), each with a shape, a colour role and its name always written:

| Kind | Shape | Token (new role, aliased to an existing port colour) |
|---|---|---|
| `items` | circle ● | `--port-items` → `--port-pixels` |
| `dataset` | square ■ | `--port-dataset` → `--port-pixels` |
| `findings` | diamond ◆ | `--port-findings` → `--port-labels` |
| `metrics` | diamond outline ◇ | `--port-metrics` → `--port-labels` |
| `model` | triangle ▲ | `--port-model` → `--port-values` |
| `predictions` | square outline □ | `--port-predictions` → `--port-regions` |
| `file` | bar ▬ | `--port-file` → `--port-report` |

- An `items` input accepts several links (union; the port label adds "(any number)").
- A `model` link bound to "current version of block X" is drawn **dashed** with a chip "current" on the edge
  (10-project-pipeline §3.19); it is not a DAG cycle.
- Incompatible drops are refused with the §3.18 reason in words ("Traditional training needs a dataset with parts
  from Split."; "Foundation training does not use a split; connect the items directly.").

### 5.3 Telling blocks apart (#164, second opinion F1)

- Default titles are unique: the second Import is "Import 2"; the user renames freely ("Import: site A").
- The second line shows the type and **key params** chosen by each manifest (Train: type · task · family; Split:
  70/20/10 · group by task; Import: target task; Predict: model or graph name), so two Train blocks differ even
  before renaming.
- Edges, the list view, the runs strip, Activity rows and live announcements all use the **title**, never the
  type alone or an id.
- Port names are translated labels (`items` → "itens", `findings` → "achados"); the kind id stays in the tooltip.

## 6. Right panel

### 6.1 Settings tab

The schema-generated inspector of workflow-editor §6.1 (fields, help under fields, Advanced folded, Reset to
default, validation linked to fields), fed by the params JSON Schema of `GET /blocks/pipeline`, plus the block's
own extras from `frontend/src/blocks/<id>/Inspector.tsx` (10-project-pipeline §9.3). Compact header (audit I1):
title field, type line, help behind an ⓘ button. Changing a param marks the draft unsaved and, after save, the
block stale ("settings changed"). Read-time thresholds are edited on the stage screen, not here.

At the end of the tab: **Next block** list (the same follow-ups as the chips, §7.2) for keyboard users.

### 6.2 Results tab

```
│ Results                                         │
│ ✓ Up to date · last run #4 · 25 Dec 14:02 · 38m │
│ Made m7 (candidate) · mAP50 0.71 ± 0.03, n = 214 │  block's Results.tsx body
│ [Open model card ↗]                              │
│ ─────────────────────────────────────────────── │
│ Files of run #4                                  │
│   Input            0.2 MB   kept   [Remove…]     │
│   Output           1.9 GB   kept   [Remove…]     │
│   Temporary files  6.1 GB          [Clear]       │
│   Resume: possible from epoch 31 (needs temp.)   │
│ This block, all runs: 14.3 GB                    │
│   [Clear temporary files of all runs (11.0 GB)]  │
│ ─────────────────────────────────────────────── │
│ History (4)                                      │
│  #4 ✓ 25 Dec 14:02 · 38m · 8.2 GB          ⋯    │
│  #3 ✕ 24 Dec 09:10 · "CUDA out of memory"  ⋯    │
│  #2 ✓ 22 Dec · output removed              ⋯    │
│  ‹ Previous  Next ›                              │
```

- **Summary**: state, run number, start time, duration; the block's own result line and link from
  `frontend/src/blocks/<id>/Results.tsx` (e.g. Quality "31 flagged: 12 blurry, 19 dark"; Split "v3 · 868 / 248 /
  124 · no leaks"). **Stale**: why ("Annotate has 10 new labels since this run"; "the settings changed"), with
  **Run block** and **Run from here**.
- **Files of the selected run** (decision 12): Input, Output, Temporary files with sizes (`Intl` units); a resumable
  run says so.
  - **Clear** (temporary files) asks only when the run is resumable: "Clear 6.1 GB of temporary files? This run
    can no longer resume." Refused while the run is active (CL rule).
  - **Remove…** (output or input) opens the dependents dialog (§6.3).
- **Block total** and **Clear temporary files of all runs** (asks, lists how many runs; skips the active one).
- **History**: block runs of this block, newest first, cursor paged (10); each row: number, icon + word, time,
  duration or error, total size; `⋯`: Select run (shows its files above), Copy details, Clear temporary files,
  Remove output, Remove input. A row with removed output says "output removed".

### 6.3 Remove output / input dialog

```
Remove the output of Train 2, run #4?
1.9 GB: model weights and the training report.
These use it and will need a run:
  • m7 is used by Predict "Street cams" (current model)   ✕ cannot remove: promote another version first
  • Evaluate "Compare v6 v7"                              becomes "Needs a run"
The run stays in the history with its fingerprints (lineage is kept).
                                                     Cancel   [ Remove output ]
```

- From `GET …/dependents` (M2 item 14). A **current** model version blocks the removal with the reason and a link
  **Open model versions** (10-project-pipeline §6.3); the danger button is disabled.
- Removing **input** says: "The frozen list of items of this run is removed. Run #4 can no longer be repeated
  exactly; its output stays." (inputs are small; the dialog says the size anyway).
- After removal: the node may turn "Output removed"; consumers turn stale; a toast "Removed 1.9 GB."

## 7. Interactions

### 7.1 Build

As the editor (§4 there): drag from the palette, click/Enter to add at the centre, quick add `/`, **Add after** a
selected block with auto-connect when exactly one compatible pair exists, drop a wire on empty canvas to add a
connected block, keyboard connect list, multi-select, move, delete with Undo toast, duplicate, Tidy up, undo/redo
(100 steps), local draft `vwb.pipelineDraft.<pid>`, restore banner and draft lock, leave guard, live validation
(`POST …/pipeline/validate`, 500 ms quiet), save refused while invalid (product decision Q2 of the editor),
save conflict (`409 pipeline_version_conflict`), read-only older versions (`?v=`).

### 7.2 Next chips (never templates)

- When **one block is selected** and it has a free or multi-link output, a row of up to four chips appears under
  it: "Next: [Quality] [Duplicates] [Annotate] [Select items]" (Q4).
- The list comes from the catalogue: blocks whose input kind accepts this output and that pass §3.18 for this
  node (after a foundation Train no Split is offered; after Split only traditional Train, Evaluate and Export
  dataset), ordered by a `suggested_next` hint in each manifest; **+ More** opens quick add filtered to compatible
  blocks.
- A chip adds the block to the right (24 px clear of others), connects it, selects it and opens Settings. One undo
  step. Nothing else is added: a chip is one block, never a chain.
- Hidden in read-only, while dragging, and below 60 % zoom.

### 7.3 Open a stage screen (decision 16)

- **Double-click** a node, **Open ↗** in the panel header, `O` on a focused node, or **Open** in the list view
  → `/p/:pid/blocks/:bid` (the block's default view; #173). Single click only selects.
- The stage screen has a back link "‹ Canvas" that returns to the same view (zoom, pan, selection from the URL).
- Opening a block whose input never ran shows the stage screen's blocked card (activelabel `blockedState`):
  "Import B has not run yet. Run it to see its data here." **Run Import B**.
- Open saves a valid draft as a new canvas version first, so a block added in the draft opens at once; an
  invalid draft cannot be opened from and shows its issues (Q1).

### 7.4 Run (decision 11)

| Control | Where | Does | Refused when |
|---|---|---|---|
| **Run pipeline** (primary) | bar; phone header | every stale or never-run block, in topological order, independent branches in parallel; up-to-date blocks reuse their outputs | pipeline invalid (`pipeline_invalid`); a run already active ("A pipeline run is going on. Cancel it or wait.") |
| **Run block** | panel Run ▾; node menu; list item; `Ctrl/⌘+Enter` | this block on its current inputs | an input never ran (`input_not_ready`: "Run Import B first." **Run from Import B**); this block is running (`block_run_active`) |
| **Run from here** | panel Run ▾; node menu; `Ctrl/⌘+Shift+Enter` | this block, then every stale block downstream | as Run block |
| **Run selected** | with several blocks selected: panel and node menu | the selected blocks and what they need between them, in order | as above |
| **Cancel run** | bar (while active) | the whole pipeline run: waiting and running activities | — |
| **Cancel** (one block) | panel; node menu; runs strip row | that block run; its downstream in this run becomes "Not run" | — |
| **Retry** | panel of a failed block | Run from here on it | — |

- **Saved version only** (Q1): with unsaved changes, any Run saves a valid draft as a new canvas version first,
  with no dialog; an invalid draft cannot run and its issues are shown. Every run points to a saved version.
- **Plan preview** before Run pipeline and Run from here: every block that will run, ticked, with GPU blocks,
  human waits, weights downloads and licence prompts flagged ([10](../10-project-pipeline.md) §5.1).
- **Licence and consent gates** before queueing (`licence_required`, `weights_consent_required`): a dialog with
  the licence or the weights size and licence, **Accept and run** / Cancel (activelabel `licences.py`, CL
  `weights.py`); accepting is stored in Settings → Licences and downloads.
- **Human blocks** (Review, Annotate): running one sets it to *Waiting for people*; their downstream waits, other
  branches go on (Q7 of 10-project-pipeline). The node shows **Open** and the remaining count; **Mark done** /
  **Mark reviewed** live on the stage screen and in the panel.
- On start, a polite toast "Pipeline run 31 started: 4 blocks." and the runs strip expands to one line; the
  Activity drawer lists each block run as "Train · Train 2 · Street scenes" in its queue ("GPU queue"), never
  `block.train` (#149).
- **Stop dialog** (#166): the trigger says **Stop…**, the dialog "Stop pipeline run 31? Finished blocks keep their
  outputs. Running blocks stop; Train can resume from its last epoch." buttons **Keep running** · **Stop run**.

### 7.5 Live updates

SSE `block_run.updated` and `pipeline_run.updated` (M2 item 13) update node states, progress, the strip and the
panel at most every 2 s; the canvas never moves nodes or focus because of an update. A reconnect resyncs from
`GET …/pipeline/state` (replay as today).

### 7.6 URL state

As editor §4.7, with: `node=<bid>`, `panel=settings|results`, `run=<block_run_id>` (selected history row),
`strip=open`, `view=list`, `v=<n>`, `dialog=save|run|remove`. Refresh restores; Back closes dialogs and leaves the
canvas.

## 8. Keyboard and screen reader

Everything in workflow-editor §8 applies (regions and F6, Tab through nodes in topological order then edges,
port navigation, connect list, shortcuts dialog `?`, list view `Ctrl/⌘+Shift+L`, reduced motion). Additions:

### 8.1 Regions

Bar (`role="toolbar"` for the edit buttons; the version picker is **outside** the toolbar, second opinion F3),
palette (`<nav>` with `h2` "Blocks"), canvas (`role="application"`, `aria-roledescription` "pipeline canvas"),
right panel (`<aside>` with `h2` "Block settings" / "Block results" / "Project summary"), runs strip
(`<section>` `h2` "Pipeline run"). Heading outline h1 project name → h2 regions (F4).

### 8.2 Keys (canvas focus unless noted)

| Keys | Action |
|---|---|
| `O` | Open the focused block's screen |
| `Ctrl/⌘+Enter` | Run block (focused or selected) |
| `Ctrl/⌘+Shift+Enter` | Run from here |
| `Ctrl/⌘+Alt+Enter` | Run pipeline (also in the command palette) |
| `N` | Focus the Next chips of the selected block (arrows move, Enter adds, Esc returns) |
| `R` | Switch the right panel to Results (`S` to Settings) |

Single-key shortcuts never fire inside fields (WCAG 2.1.4) and are listed in the `?` dialog.

### 8.3 List view

Each item: heading "3. Duplicates — Duplicates, running 42 %, about 3 minutes left", then "Inputs: items from
Import: site A, Import: site B. Outputs: findings to Review." and buttons **Open**, **Settings**, **Results**,
**Run block**, **Run from here**, **Connect…**, **Delete**, **Show on canvas**. It is a full editing and running
path, and the phone view (read-only for edits).

### 8.4 Announcements (#166, second opinion F6)

One polite live region:
- pipeline run started (with block count), each block **finished, failed or waiting for people** (by title), run
  finished ("Pipeline run 31 finished: 4 up to date, 1 waiting for people.") or stopped;
- progress of a running block only at 25 / 50 / 75 %, at most every 10 s across all blocks;
- edit results as the editor (connected, added, deleted, "2 issues" only when the count changes), removal results
  ("Removed 1.9 GB.").
Failures are announced once; per-item progress never is. Node `aria-label`: "{title}, {type}, {state}, {key
line}, {n} issues".

### 8.5 Contrast and size

Non-text 3:1 for state borders, port glyphs, edges and the dashed "current" link against `--bg-canvas` and
`--bg-surface`, both themes and high contrast (token contrast test). State words use `--text`; the muted key line
uses the corrected muted role of #150. Selection: accent outline 3 px + check in the title row, not
`--bg-selected` alone (C3). Below 60 % zoom only title and state icon + word show, and the zoom tooltip suggests
the list view.

## 9. Copy (en / pt)

pt keeps English technical terms (pipeline, workflow, embedding, checkpoint, mAP, ETA, GPU, CPU, ONNX), says
"bloco", and keeps "task" and "job" (home Q6). Block names are translated in pt, as the item blocks are today
(Detect → Detectar): Import → Importar, Select items → Selecionar itens, Quality → Qualidade, Duplicates →
Duplicatas, Outliers → Outliers, Label check → Verificar rótulos, Review images → Revisar imagens,
Annotate → Anotar, Predict → Predizer, Split → Split, Train → Treinar, Evaluate → Avaliar (decision 28; the
full table is [12-ui-conventions.md](../12-ui-conventions.md) §1.2). Keys under `canvas.*`; ICU plurals.

| Key | en | pt |
|---|---|---|
| `canvas.title` | Canvas | Canvas |
| `canvas.palette` | Blocks | Blocos |
| `canvas.palette.search` | Search blocks | Buscar blocos |
| `canvas.cat.data` / `curation` / `labelling` / `inference` / `datasets` / `models` | Data · Curation · Labelling · Inference · Datasets · Models | Dados · Curadoria · Rotulagem · Inferência · Datasets · Modelos |
| `canvas.empty.title` | This canvas is empty. | Este canvas está vazio. |
| `canvas.empty.body` | Start with Import: it brings images, videos or labels into tasks and jobs. Then link the blocks you need, in the order you choose. | Comece pelo Importar: ele traz imagens, vídeos ou rótulos para tasks e jobs. Depois ligue os blocos de que precisar, na ordem que escolher. |
| `canvas.empty.addImport` | Add Import | Adicionar Importar |
| `canvas.empty.browse` | Browse all blocks | Ver todos os blocos |
| `canvas.next` | Next: | Próximo: |
| `canvas.nextMore` | More | Mais |
| `canvas.nextList` | Next block | Próximo bloco |
| `canvas.runPipeline` | Run pipeline | Executar pipeline |
| `canvas.runBlock` | Run block | Executar bloco |
| `canvas.runFromHere` | Run from here | Executar daqui em diante |
| `canvas.runSelected` | Run selected | Executar selecionados |
| `canvas.cancelRun` | Stop… | Parar… |
| `canvas.cancelBlock` | Stop this block | Parar este bloco |
| `canvas.retry` | Retry | Tentar de novo |
| `canvas.open` | Open | Abrir |
| `canvas.back` | Canvas | Canvas |
| `canvas.runStatus` | Run {number}: {running} running · {waiting} waiting for people | Execução {number}: {running} em execução · {waiting} aguardando pessoas |
| `canvas.runStarted` | Pipeline run {number} started: {count, plural, one {# block} other {# blocks}}. | Execução {number} do pipeline iniciada: {count, plural, one {# bloco} other {# blocos}}. |
| `canvas.runFinished` | Pipeline run {number} finished: {done} up to date, {waiting} waiting for people, {failed} failed. | Execução {number} do pipeline terminou: {done} atualizados, {waiting} aguardando pessoas, {failed} com falha. |
| `canvas.state.neverRun` / `upToDate` / `stale` / `queued` / `running` / `waiting` / `failed` / `cancelled` / `outputRemoved` / `notRun` | Never run · Up to date · Needs a run · Queued · Running {percent} % · Waiting for people · Failed · Cancelled · Output removed · Not run | Nunca executado · Atualizado · Precisa executar · Na fila · Em execução {percent} % · Aguardando pessoas · Falhou · Cancelado · Saída removida · Não executado |
| `canvas.stale.newItems` | +{count} new images | +{count} imagens novas |
| `canvas.stale.newLabels` | {count} new labels in {block} | {count} rótulos novos em {block} |
| `canvas.stale.params` | settings changed | configurações alteradas |
| `canvas.stale.upstream` | {block} ran again | {block} executou de novo |
| `canvas.readTime` | Thresholds apply when read: changing them does not need a run. | Os limiares valem na leitura: mudá-los não exige executar. |
| `canvas.queued` | {position, selectordinal, one {#st} two {#nd} few {#rd} other {#th}} in the {queue} · about {eta} | {position}º na {queue} · cerca de {eta} |
| `canvas.estimate` | about {duration} (from {count, plural, one {# earlier run} other {# earlier runs}}) | cerca de {duration} (de {count, plural, one {# execução anterior} other {# execuções anteriores}}) |
| `canvas.waiting.review` | {count} to review | {count} para revisar |
| `canvas.waiting.jobs` | {count, plural, one {# job left} other {# jobs left}} | {count, plural, one {falta # job} other {faltam # jobs}} |
| `canvas.notRunAfter` | after {block} failed | depois que {block} falhou |
| `canvas.rebuild` | Run it again to rebuild. | Execute de novo para refazer. |
| `canvas.inputNotReady` | {block} has not run yet. Run it first. | {block} ainda não executou. Execute-o primeiro. |
| `canvas.runFromBlock` | Run from {block} | Executar a partir de {block} |
| `canvas.blockRunActive` | {block} is already running. | {block} já está em execução. |
| `canvas.pipelineRunActive` | A pipeline run is going on. Stop it or wait. | Há uma execução do pipeline em andamento. Pare-a ou espere. |
| `canvas.autoSaved` | Saved as canvas v{n} before running. | Salvo como canvas v{n} antes de executar. |
| `canvas.invalidDraft` | Fix {count} issues to run. | Corrija {count} problemas para executar. |
| `canvas.stop.title` | Stop pipeline run {number}? | Parar a execução {number} do pipeline? |
| `canvas.stop.body` | Finished blocks keep their outputs. Running blocks stop; a training can resume from its last epoch. | Blocos concluídos mantêm suas saídas. Blocos em execução param; um treino pode continuar da última época. |
| `canvas.stop.keep` | Keep running | Continuar executando |
| `canvas.stop.confirm` | Stop run | Parar execução |
| `canvas.panel.settings` / `results` / `summary` | Settings · Results · Project summary | Configurações · Resultados · Resumo do projeto |
| `canvas.results.lastRun` | Last run #{number} · {date} · {duration} | Última execução nº {number} · {date} · {duration} |
| `canvas.results.files` | Files of run #{number} | Arquivos da execução nº {number} |
| `canvas.results.input` / `output` / `tmp` | Input · Output · Temporary files | Entrada · Saída · Arquivos temporários |
| `canvas.results.kept` | kept | mantido |
| `canvas.results.resume` | Resume: possible from epoch {epoch} (needs the temporary files) | Retomada: possível a partir da época {epoch} (precisa dos arquivos temporários) |
| `canvas.results.blockTotal` | This block, all runs: {size} | Este bloco, todas as execuções: {size} |
| `canvas.results.clear` | Clear | Limpar |
| `canvas.results.clearAll` | Clear temporary files of all runs ({size}) | Limpar arquivos temporários de todas as execuções ({size}) |
| `canvas.results.clearResumable` | Clear {size} of temporary files? This run can no longer resume. | Limpar {size} de arquivos temporários? Esta execução não poderá mais ser retomada. |
| `canvas.results.history` | History ({count}) | Histórico ({count}) |
| `canvas.results.removed` | output removed | saída removida |
| `canvas.remove.outputTitle` | Remove the output of {block}, run #{number}? | Remover a saída de {block}, execução nº {number}? |
| `canvas.remove.inputTitle` | Remove the input of {block}, run #{number}? | Remover a entrada de {block}, execução nº {number}? |
| `canvas.remove.dependents` | These use it and will need a run: | Estes usam isto e vão precisar executar: |
| `canvas.remove.current` | {model} is the current model of {block}. Promote another version first. | {model} é o modelo atual de {block}. Promova outra versão primeiro. |
| `canvas.remove.lineage` | The run stays in the history with its fingerprints. | A execução fica no histórico com suas impressões digitais (fingerprints). |
| `canvas.remove.inputBody` | The frozen list of items of this run is removed. It can no longer be repeated exactly; its output stays. | A lista congelada de itens desta execução é removida. Ela não poderá mais ser repetida exatamente; a saída fica. |
| `canvas.remove.confirmOutput` / `confirmInput` | Remove output · Remove input | Remover saída · Remover entrada |
| `canvas.removed` | Removed {size}. | {size} removidos. |
| `canvas.licence.title` | Accept the licence of {family}? | Aceitar a licença de {family}? |
| `canvas.licence.confirm` | Accept and run | Aceitar e executar |
| `canvas.weights.body` | {family} downloads {size} of weights under the {licence} licence. | {family} baixa {size} de pesos sob a licença {licence}. |
| `canvas.port.items` / `dataset` / `findings` / `metrics` / `model` / `predictions` / `file` | items · dataset · findings · metrics · model · predictions · file | itens · dataset · achados · métricas · modelo · predições · arquivo |
| `canvas.port.many` | (any number) | (qualquer quantidade) |
| `canvas.link.current` | current | atual |
| `canvas.summary.tips` | Press / to add a block, ? for the shortcuts. | Pressione / para adicionar um bloco e ? para os atalhos. |
| activity name (any block kind) | {blockType} · {blockTitle} · {project} | {blockType} · {blockTitle} · {project} |

Issue messages for the §3.18 codes (`pipeline_cycle`, `port_kind_mismatch`, `port_single_link`,
`train_needs_split`, `foundation_no_split`, `split_no_labels`, `evaluate_no_measure_set`,
`label_check_geometry_only`, `predict_no_model`, `licence_required`, `weights_consent_required`) follow the editor's
§7.4 pattern (what is wrong + what to do) and are written with the backend PR that adds each code (M2 item 8);
the two sentences of §5.2 are the model.

## 10. Tokens

Reused: everything in workflow-editor §9 (`--canvas-dot`, `--edge`, `--node-w`, `--palette-w`, `--inspector-w`,
port colours), status roles and their `-soft` backgrounds for state chips, `--accent` for running and
selection, `--focus-ring`, `--shadow-popover` for menus and the drawer, `--z-overlay` for the 1024–1439 drawer,
`--sidebar-w-collapsed`, `--touch`, `--dur-base`/`--ease-out`.

New semantic roles (aliases, no new primitives; each passes the token contrast test):

| Token | Value |
|---|---|
| `--port-items`, `--port-dataset` | `var(--port-pixels)` |
| `--port-findings`, `--port-metrics` | `var(--port-labels)` |
| `--port-model` | `var(--port-values)` |
| `--port-predictions` | `var(--port-regions)` |
| `--port-file` | `var(--port-report)` |
| `--runs-strip-h` | 40px (expanded 200px) |
| `--bar-h` | 48px (the one bar) |

## 11. Backend needs (M2, #175)

Paths are proposals mirroring `web/api/workflow_versions.py`; final names land with each M2 PR.

| Need | Proposed endpoint | M2 item (#175 / §11) |
|---|---|---|
| Palette | `GET /api/v1/blocks/pipeline` → type, version, category, ports (kind, many), params JSON Schema, i18n keys, icon, device needs, `human: bool`, `summary_fields` (key params for the node's second line), `suggested_next` | 2 / #9 |
| Versions | `POST /projects/{pid}/pipeline/versions` (with `base_number`, `409 pipeline_version_conflict`), `GET …/versions`, `…/versions/latest`, `…/versions/{n}`, `POST …/pipeline/validate` | 3 / #10 |
| State of every block | `GET /projects/{pid}/pipeline/state` → per block: state, stale reasons, last block run id, progress, ETA, waiting count, key line values, sizes (input, output, tmp); project totals | 5 / #12 |
| Run history | `GET /projects/{pid}/pipeline/blocks/{bid}/runs?cursor=`; `GET /block-runs/{id}` with artifacts (role, bytes), resume level; `GET /projects/{pid}/pipeline/runs?cursor=` | 4 / #11 |
| Run | `POST /projects/{pid}/pipeline/runs` body `{version_number, scope: "block" \| "from" \| "selected" \| "all", block_ids}` → 202 pipeline run; errors `pipeline_invalid`, `input_not_ready` (with the block), `block_run_active`, `pipeline_run_active`, `licence_required`, `weights_consent_required` (with size and licence) | 6 / #13 |
| Cancel | `POST /pipeline-runs/{id}/cancel`, `POST /block-runs/{id}/cancel` | 6 / #13 |
| Live | SSE `block_run.updated`, `pipeline_run.updated` (state, progress, eta) with replay | 6 / #13 |
| Human blocks | `POST /block-runs/{id}/done` (Mark done / Mark reviewed) | 5 / #12 (contract), view in #173 |
| Clear and remove | `POST /block-runs/{id}/tmp/clear`, `POST /projects/{pid}/pipeline/blocks/{bid}/tmp/clear`; `GET /block-runs/{id}/dependents?role=output\|input`; `DELETE /block-runs/{id}/output`, `…/input`; errors `run_active`, `model_is_current` | 7 / #14 |
| Project-wide clear | `POST /projects/{pid}/tmp/clear` | 7 / #14 |

Not in M2: the ETA from earlier runs (computed on the client from run history, CL `train-estimate.js`, no
endpoint); per-block result lines come from each block's own routes (M4–M9).

## 12. Split into pull requests

Small, merged at once; review fixes go in the next PR.

| # | Content | Depends on |
|---|---|---|
| C1 | `graph/` extracted from `workflow/` (M1 item 7), no behaviour change | M1 |
| C2 | Canvas read-only: route `/p/:pid`, one bar, focused layout per breakpoint, palette by category from the catalogue, dataset port shapes, node anatomy with states from `pipeline/state`, list view, phone list, project-not-found reuse, Overview retired | C1, M2 items 2, 3, 5 |
| C3 | Edit and save: add, connect, delete, Next chips, unique default titles, Settings tab from the schema, draft, validation, save, conflict, older versions | C2, M2 item 3 |
| C4 | Run controls (pipeline, block, from here, selected, cancel, retry), Save and run, licence and consent dialogs, SSE states, runs strip, stop dialog, announcements, Activity naming | C3, M2 item 6 |
| C5 | Results tab: last run, stale reasons, history paged, input / output / tmp sizes, Clear, Clear all runs, Remove with dependents, project summary with project-wide clear | C4, M2 item 7 |
| C6 | Open: double-click / `O` / Open to `/p/:pid/blocks/:bid`, back link keeps the view, blocked card, redirects from old stage routes and `/p/:pid/workflow` | C2, #173 |

## 13. Reviewer checklist (designer + UX/UI)

- [ ] The common checklist of workflow-editor §11 (1440/1280/1024/800/375 px, 320 px reflow, tokens, themes, en +
      pt, keyboard, screen reader, reduced motion, URL state, one primary per region).
- [ ] At 1280 and 1024 px the canvas keeps ≥ 900 px of width with a block selected; Fit shows block titles readable
      (audit E1, second opinion top 3).
- [ ] Newcomer, mouse only and keyboard only: empty canvas → Add Import → Next chip Quality → Next chip Review →
      Save version → Run pipeline; no template offered anywhere.
- [ ] Two Train blocks and two Import blocks are told apart on the node, in edges, the list view, the strip,
      Activity and announcements (#164).
- [ ] Every state of §5.1 reads in greyscale (icon, word, border style); high contrast checked.
- [ ] Run block refused with `input_not_ready` says which block and offers to run from it; Run pipeline skips
      up-to-date blocks; a failed block stops only its downstream; human blocks wait and show Open.
- [ ] Stop dialog uses Stop… / Keep running / Stop run; announcements at most every 10 s, by title (#166).
- [ ] Activity drawer names block runs by type, title and project, in the right queue (#149).
- [ ] Results tab: sizes match Storage; Clear on a resumable run warns; Remove output of a current model is
      refused with the reason; consumers turn "Needs a run".
- [ ] Double-click, Open and `O` open the stage screen; "‹ Canvas" returns to the same zoom, pan and selection.
- [ ] Phone: list with states, Run pipeline, Run block, Open (Review), Results sheet with Clear.
- [ ] No dead controls (#148): only registered blocks in the palette; no disabled "coming soon".

## 14. Open questions

**Answers (2026-12-26).** Working proposals, open to review, unless a decision is named.

- **Q1** Run and Open **save a valid draft first**, with no dialog (the panel found the "Save and run" dialog a
  wall); every run still points to a saved version.
- **Q2** **Yes**: the project opens on its canvas; the Overview page is retired.
- **Q3** **Yes**: Run pipeline, Run block and Stop on a phone; editing stays on larger screens.
- **Q4** Next chips **only on the selected block**: one suggestion plus More….
- **Q5** **No labelled frames** for now.
- **Q6** **Translate** block names, with the type id in the tooltip (decision 28).
- **Q7** **Keep every run row**; files can be removed; "Clear temporary files of older runs" per block.
- **Q8** A **minimap from 12 blocks**, with level-of-detail nodes below 50 % zoom, in slice 3.

No question specific to this screen stays open.
