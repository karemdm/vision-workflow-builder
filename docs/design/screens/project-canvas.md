# Screen spec — Project canvas (the pipeline map)

Status: **draft for review** (issue #172, pipeline redesign). Prepared with AI assistance; every decision
here needs human review before it becomes binding. It refines [10-project-pipeline.md](../10-project-pipeline.md)
§3.18, §5, §6.3 and §7 and decisions 1, 3, 7, 11, 12, 16, 18 and 19. The canvas **reuses today's workflow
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
  Labeling (Annotate), Inference (Predict), Datasets (Split), Models (Train, Evaluate). No Learning category:
  class balance, "Most useful first", Export dataset and Export model are **buttons on block screens**
  (decision 25), listed as action rows in the block's runs.
- **Train is one tile** that asks the type when dropped, Foundation preselected (decisions 9, 22).
- **Next chips:** one suggested block plus **More…**, only on the selected block.
- **Right panel:** tabs *Parameters / Parâmetros* (a summary; full editing on the block screen, which saves a
  canvas version) and *Last run / Última execução* (`panel=parameters|lastrun`, keys `P` and `L`). The button
  says **Save / Salvar**; the history menu lists "canvas v12".
- **Empty canvas** shows the first-run cards ([first-run.md](first-run.md), decision 24); never a template.
- **Plan preview** before Run pipeline and Run from here ([10](../10-project-pipeline.md) §5.1).
- **States** are exactly the twelve of [12](../12-ui-conventions.md) §1.6 (`never_run` Not run yet,
  `waiting_deps` Waiting for blocks before it, `waiting_user` Waiting for you, `cancelled` Stopped,
  `output_removed` Output deleted, ...); human blocks marked done stay done on Run pipeline (10 §5.3).
- **Ports:** six dataset-level kinds only (items, findings, dataset, model, predictions, metrics); exported
  files are outputs of action rows, not ports.
- **Tokens** (`--bar-h`, `--runs-strip-h`, shadows, muted text) defer to 12 §3.
- The **measure set** is a project resource, not a node.
- **Minimap and level-of-detail nodes** ship in slice 3, the minimap from 12 blocks ([12](../12-ui-conventions.md) §2).
- pt block names follow [12](../12-ui-conventions.md) §1.2 (decision 28).

### 0.1 What slice 1 ships (design check, 2026-12-28)

Slice 1 is built ([11](../11-delivery-plan.md) F8a–F12, F19). The parts of this spec that are **not in S1**, and
when they come, so no screen is judged against a promise the plan does not hold:

| Part | S1 as built | Comes with |
|---|---|---|
| Right panel tabs (§6.1 Parameters, `panel=`, keys `P` / `L`) | **Last run only**: header with the block title, **Open ↗** and ×; parameters are edited on the block screen (Open) | Open question 4 |
| Runs strip (§4.1) and **Show all runs** | not built; the run status text and **Stop…** sit in the run row under the bar | S2, with human blocks (Open question 5) |
| Issues "⚠ n" counter with a popover | an **issue strip** under the bar (F8b) with Show me per issue | kept: the strip is the S1 design |
| Project switcher in the bar (#168) | the top bar's project switcher ("Street scenes ⇕") does it | kept: no second switcher in the canvas bar |
| **Full screen** | not built | later; not planned in S1–S4 |
| Shortcuts dialog `?` | not built (the key does nothing) | the PR that adds the dialog to both editors |
| Palette as a 44 px rail, remembered (§4.1, §4.2) | the palette hides fully and opens again on each visit | implementation gap |
| Minimap, level-of-detail nodes | not built | S3 (§0) |
| Run block and Run from here | in the run row under the bar while one block is selected (secondary buttons; Run pipeline stays the only primary), and by keys | kept for S1; the panel's **Run ▾** split button joins with the Parameters tab |
| Phone row menu `⋯` (§4.4: Run block, Run from here, Stop block…, Last run sheet) | built (PR 340): **Open** and `⋯` with Run block, Run from here, **Stop…** (while the block has an active run) and Last run; the menu is clipped by the list's scroll box and only its first item shows (§13) | implementation gap: clipped menu and the **Stop block…** label (design check 343) |
| Stop one block (§7.4) from a list row, the phone menu and the run row | built (PR 340): **Stop…** opens "Stop {block}?" with **Keep running** · **Stop block** and stops only that block run | kept; the trigger becomes **Stop block…** (design check 343) |
| Parameters in list rows (§8.3) | built (PR 340) on wide screens when the canvas can be edited: opens the block screen on its Parameters tab, saving first like Open; never on a phone | kept |
| Last run on a phone (§4.4) | built (PR 340): a full-screen sheet with the Last run content, × and **Back to the blocks**; its header scrolls away with long histories | implementation gap: pinned header, full-width footer button (design check 343) |
| Project summary (§4.5) | disk use and **Clear temporary files of all blocks** only | implementation gap (name, items / tasks, pipeline word, last pipeline run, tips) |

## 1. What exists today

Read from `main` (2026-12-26).

| Piece | Today | Fate |
|---|---|---|
| Workflow editor | `frontend/src/workflow/`: `WorkflowCanvas.tsx`, `BlockNode.tsx`, `NodePort.tsx`, `BlockPalette.tsx`, `QuickAdd.tsx`, `ConnectDialog.tsx`, `GraphListView.tsx`, `inspector/`, `EditorToolbar.tsx`, `EditorPanels.tsx`, `SaveDialogs.tsx`, `ShortcutsDialog.tsx`, `ZoomControls.tsx`, `editHistory.ts`, `tidyLayout.ts` (dagre), `useViewInUrl.ts`, `graph/state/useVersionedDraft.ts` (was `useWorkflowDraft.ts`), `placement.ts` | Shared layer moves to `frontend/src/graph/` (F3 and F4 of the plan; layering in 12 §4); the canvas is a second user of it, the item-graph editor (Predict's inside) the first |
| Block catalogue | `GET /api/v1/blocks` (item-level blocks: ref, category, ports, params JSON Schema, i18n keys) | A second catalogue `GET /api/v1/blocks/pipeline` (B2) feeds the palette |
| Versions | `workflow_versions` with save, list, latest, validate, `409 workflow_version_conflict` | Mirrored as `pipeline_versions` (B3), same flows; the conflict code is `pipeline_version_conflict` |
| Running | `workflow.run` activity over items; `POST …/workflow/test` for one item | Block runs are activities submitted by the orchestrator's release model: a block's activity is submitted only when every upstream block run is done, and `activities/` does not change (10 §5.4; B4 and B5 of the plan) |
| Overview page | placeholder that states false facts (audit G2, #148) | Retired; the canvas is the project's first screen and its empty inspector shows the project summary (§4.5) |
| Sidebar | Overview, Workflow, Data, Label, Train, Results, Models, Deploy (D9) | Canvas, Data, Activity, Project settings; Models from S2 (12 §5) |

## 2. Goals and personas

**Goal**: compose the order of the project's blocks by dragging and linking them, see at a glance what
each block holds and whether it is up to date, run one block, a block and what follows, or everything, and open
the block's own screen to do the real work there. The canvas is the map; the block screen is the place to work.

| Persona | Need | Design answer |
|---|---|---|
| Newcomer | Not a blank page; know what comes next; never a fixed path forced on them | Empty canvas with the first-run cards ([first-run.md](first-run.md)); on a selected block, one **Next** chip plus **More…** with the valid follow-ups (suggestions, never templates); every state in words; messages say what to do |
| Expert | Branches for experiments, fast edits, run exactly what is needed | Quick add (`/`), Add after, multi-select, **Run from here** on a selection, staleness so "Run pipeline" skips up-to-date blocks, list view, URL state |
| ML engineer | Reproducible runs, know why a block is stale, free disk | Saved canvas versions; stale reason in the Last run panel; input / output / tmp sizes with **Clear temporary files** and **Delete output files** |
| Person doing a human block (Review, Annotate) | Find the work waiting | A person badge and "84 to review" on the node; **Open** goes straight to the block screen |
| Keyboard / screen-reader user | Same power | The editor's list view and keyboard model; run controls in the toolbar and in each list item; calm announcements |

Not goals: the block screens themselves (#173), the item-graph editor inside Predict (today's editor), a loop
block (decision 19: retraining re-runs the path), templates of any kind (decision 1).

## 3. Patterns mirrored from CL, activelabel and other tools

Neither source repo has a canvas: both have a **fixed sequence of steps** (activelabel `cv/project/stepper.js`:
seven steps in three groups; CL sidebar sections Overview, Data, Label, Models, Evaluate in
`shell/routes.js`). The canvas replaces that sequence (decision 1). What we keep from them is how a block
**looks and behaves**, now on a node.

| Pattern | Source (repo: file) | What we take | Deviation and why |
|---|---|---|---|
| A step shows its **state by its ring and icon** ("filled ring when done, amber ring with a dot for attention, a pulse when busy, never a number inside"), plus **a short number** next to it | activelabel `cv/project/stepper.js` (`STEP_ICONS`, step counts in `step_counts.js`) | Node state chip = icon + word; one **key count** line per node | The word is always written (colour and ring alone fail 1.4.1) |
| A step that cannot work yet shows **a card that says what it still needs**, with the action | activelabel `stepper.js` + `shell/widgets.js` `blockedState` | `input_not_ready` and other run refusals say what is missing and offer the fix ("Run Import first" **Run Import**) | — |
| One **next step** computed by a fixed rule ("Continue: <step>"), and a getting-started checklist while the project is new | CL `components/project-summary.js`; activelabel `cv/project/overview.js`, `overview_checklist.js` | The empty canvas says "Start with Import"; a selected block offers **Next** chips from the catalogue's valid follow-ups | Several chips, not one: the order is the user's (decision 7) |
| The project's **activity strip** (running and finished jobs) under the page | activelabel `pages/project_jobs.js` | The bottom **Runs** strip lists the activities of the current pipeline run | — |
| Activity rows: what and which step, state and time, progress, time left, **Cancel** | CL `shell/activity.js`, `pages/activity.js`; activelabel `shell/queue_indicator.js` | Same row in the strip and on the node (progress, ETA) | Rows are named by block title, never by kind (#149) |
| **Time estimate** from earlier runs, an upper bound, never a fixed number | CL `shell/train-estimate.js` | "about 40 min (from 2 earlier runs)" on Train, Predict and Evaluate nodes while queued | Shown only when an earlier run exists |
| Clears **ask first and are refused while an activity runs**; caches rebuilt when needed | CL `components/storage-card.js` | Clear temporary files and Delete output files follow it | Per run and per block, not only per workspace |
| Remove the **checkpoints of runs not saved as a model**, delete **old runs** by age, sizes by category | activelabel `cv/project/storage.js` | "Clear temporary files of older runs" on a block; sizes for input / output / tmp | — |
| **What goes with it** before removing | CL `components/delete-impact.js`; activelabel `images/delete-impact` | Delete output files lists its dependents (model versions used by Predict, dataset versions used by Train) | — |
| **Current version** badge on models; manual promotion | CL `ml/versions/`; activelabel models step | Train node key count "m7 current · mAP50 0.71 (0.68–0.74)" | — |
| Command palette with the **page's own actions** | CL `shell/palette.js` | Ctrl/⌘+K lists Run pipeline, Run block, Open, Add block on this screen | — |
| Other tools (public docs, not re-read for this spec) | Dataiku Flow "Build: only this / downstream / required upstream" ([docs](https://doc.dataiku.com/dss/latest/flow/building-datasets.html)); Dagster asset graph "Materialize", stale and up-to-date markers ([docs](https://docs.dagster.io/guides/build/assets)); KNIME node status under each node (not configured, configured, executed); Roboflow Workflows and Node-RED as in workflow-editor §12 | Run block = "build only this", Run from here = "build downstream"; a visible stale marker with the reason; the state under the node in words | KNIME's traffic-light colours alone are avoided |

## 4. Layout

Decision 16: the canvas only composes the order. Each block has three things on this screen: its node, its
**Parameters** (inspector) and its **Last run** (history, sizes, delete buttons). Its data lives in its own
block screen, reached with **Open**.

### 4.1 Desktop ≥ 1440 px

Focused layout from the audits (E1 and the 1024–1279 band, #147): the app sidebar is collapsed to icons on this
route at every width (the person's own choice in the sidebar toggle wins and is remembered), the page title and the toolbar share **one bar** (no page purpose line above it: the `h1` is the project name in the bar, §8.1), palette and right panel collapse and are remembered,
and **Full screen** hides the app chrome.

```
┌ Top bar ─────────────────────────────────────────────────────────────── [⌘K] [Activity 2] [☰] ┐
├──┬─────────────────────────────────────────────────────────────────────────────────────────────┤
│▣ │ Street scenes ▾  · Canvas   [canvas v12 ▾] ● Unsaved · ⚠ 1  ↶ ↷ ⊞ ⤢   [Save]               │ one bar
│◫ │                       ◌ Run 31: 2 running · 1 waiting for you  [Stop…] [▶ Run pipeline]        │
│⚙ ├──────────┬────────────────────────────────────────────────────────────┬────────────────────┤
│  │ BLOCKS   │                                                            │[Parameters][Last run]│
│  │ [Search /]│  ┌──────────────┐   ┌──────────────┐   ┌──────────────┐  │ Train 2            │
│  │ Data     │  │▣ Import: site A│●─▶│◇ Quality      │◆─▶│👤 Review      │  │ Train · foundation │
│  │  Import  │  │✓ Up to date    │ ┌▶│✓ Up to date   │ ┌▶│👤 For you     │  │ ✓ Up to date       │
│  │  Select… │  │1,240 img·2 tasks│ │ │31 flagged     │ │ │84 to review   │  │ [Open ↗] [Run ▾]   │
│  │ Curation │  └──────────────┘  │ └──────────────┘  │ └──────────────┘  │ ─────────────────  │
│  │  Quality │  ┌──────────────┐  │ ┌──────────────┐  │        │          │ Last run #4        │
│  │  Dupl…   │  │▣ Import: site B│●┴▶│◇ Duplicates   │◆─┘        ▼          │ 25 Dec 14:02 · 38m │
│  │ Labeling │  │↻ Needs a run   │   │◌ Running 42 % │   ┌──────────────┐  │ Input   0.2 MB     │
│  │  Annotate│  │+300 new images │   │ETA 3 min      │   │✎ Annotate    │  │ Output  1.9 GB     │
│  │ Inference│  └──────────────┘    └──────────────┘   │– Not run yet  │  │ Temp.   6.1 GB     │
│  │ Datasets │       Next: [Annotate] [More…]                              │  [Clear temporary  │
│  │ Models   │                                                            │   files]  Delete ▾ │
│  │          │                                          [−] 85 % [+] [Fit]│ History (4) ▸      │
│  │ 240 px   ├────────────────────────────────────────────────────────────┴────────────────────┤
│  │          │ Run 31 · started 14:02 by you · Import B ✓ · Duplicates ◌ 42 % · Review 👤 · Train ○ │ runs strip
└──┴──────────┴──────────────────────────────────────────────────────────────────────────────────┘
```

- **One bar** (`--bar-h`): project switcher (`Street scenes ▾`, #168) · "Canvas" · canvas history menu ("canvas v12") · save status ·
  issues count · undo/redo · Tidy up · Full screen · **Save**; second row right: pipeline-run status text,
  **Stop…** (only while a run is active), **Run pipeline** (primary). Fit and zoom live only in the floating
  canvas control (one set, audit E4). Run block and Run from here are in the right panel and the node menu (§6).
- **Palette** (`--palette-w` 240 px, collapsible to a 44 px rail): categories Data, Curation,
  Labeling, Inference, Datasets, Models (no Learning category: small functions are buttons, decision 25), each row icon + name + one plain sentence on **two
  lines** (audit I3), search over names, sentences and port kinds. Only blocks registered by
  `GET /blocks/pipeline` are listed; nothing "coming soon" (#148).
- **Canvas**: React Flow as in the editor; zoom 25–200 %; dagre Tidy up left to right; branches are just
  several links from one output (decision 18).
- **Right panel** (`--inspector-w` 360 px, collapsible): tabs **Parameters** and **Last run** for the selected block
  (§6); the project summary when nothing is selected (§4.5). Header: block title, "type · key param" line, state
  chip, **Open ↗** (secondary) and **Run ▾** (split button: Run block · Run from here).
- **Runs strip** (`--runs-strip-h`, expands to 200 px): the current or last pipeline run as a horizontal list of its block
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

The list view (§8.3) read-only for the graph, but **runs work** (10-project-pipeline §7, responsive rules):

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

Each row shows **Open** and a `⋯` menu with, in the shared order of §8.3: Run block, Run from here,
**Stop block… / Parar bloco…** (only while the block has a queued, waiting or running run) and **Last run**.
Parameters, Connect…, Remove and Show on canvas are not offered on a phone. The menu opens under its `⋯`
trigger, is never clipped by the list (it is drawn above the page, flipping up near the bottom edge), and
keyboard opening puts the focus on its first item.

Decision (design check 343): the block stop says **Stop block… / Parar bloco…**, not "Stop": the bar's
**Stop…** (whole pipeline run) shows at the same time, so the two need different words; the ellipsis says a
dialog asks first. The dialog is "Stop {block}?" / "Parar {block}?", "Other blocks keep their outputs." /
"Os outros blocos mantêm suas saídas.", "Blocks after it in this run will not start." / "Os blocos depois
dele nesta execução não vão começar.", **Keep running** · **Stop block** (danger) / **Continuar executando** ·
**Parar bloco**.

**Last run sheet** (decision, design check 343): on a phone **Last run** opens a full-screen sheet
(`role="dialog"`, labelled by its heading):

```
┌──────────────────────────────┐
│ Last run                  ×  │  pinned while the content scrolls
│ Predict                      │
├──────────────────────────────┤
│ ✓ Up to date · 3 items       │
│ Files of run #2   in · out   │
│ [🗑 Delete output files…]    │
│ Temporary files · Advanced ▸ │
│ This block, all runs: 20 kB  │
│ History (2 runs) …           │
│ [ ← Back to the blocks     ] │  full width, end of the content
└──────────────────────────────┘
```

Same content as the side panel (§6.2); deleting files is allowed (it asks first, §6.3), since run files are
not graph edits. × and **Back to the blocks / Voltar aos blocos** both close it; Esc too. The focus goes to
the sheet heading on open and back to the `⋯` trigger on close. The Review grid opens on a phone; the
annotator does not (block screen spec #173).

### 4.5 Nothing selected: project summary

The right panel without a selection shows (replaces the Overview page): project name and types, items / tasks /
labeled share, the pipeline state word, the last pipeline run with its result, the project's disk use split into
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
│ m7 current · mAP50 0.71 (0.68–0.74)      │ one key count line
└──────────────────────────────────────────┘
          Next: [Evaluate] [More…]     ← only on the selected block: one suggestion plus More… (Q4)
```

### 5.1 States (never by colour alone)

Each state has an icon, a word and a border style; the border style alone also differs, so the state reads in
greyscale and high contrast. The words are the one map of [12](../12-ui-conventions.md) §1.6; icons come from
the one `StatusChip` map, shared with the Home rows (Home collapses `stale`, `cancelled` and `output_removed`
into "Needs a run" on purpose). A block downstream of a failed block is not started in this run: it shows its
own state with the reason in the key line ("after Duplicates failed"); there is no separate "Not run" state.

| State (`id`) | Icon + word (en / pt) | Border | Key line / extra |
|---|---|---|---|
| `never_run` | – Not run yet / Ainda não executado | default 1 px | what it will make ("Makes a dataset version") |
| `up_to_date` | ✓ Up to date / Atualizado | `--success` 2 px solid | its key count |
| `stale` | ↻ Needs a run / Precisa executar | `--warning` 2 px dashed | the reason, short ("+300 new images", "settings changed", "Import A ran again") |
| `queued` | ○ Queued / Na fila | `--info` 2 px dotted | position and ETA ("2nd in the GPU queue · about 40 min") |
| `waiting_deps` | ○ Waiting for blocks before it / Aguardando blocos anteriores | `--info` 2 px dotted | which block it waits for ("after Duplicates") |
| `running` | ◌ Running 42 % / Executando 42 % | `--accent` 2 px solid + progress bar 3 px at the bottom | ETA; the icon spins only without reduced motion |
| `waiting_user` | 👤 Waiting for you / Aguardando você | `--info` 2 px solid | remaining work ("84 to review", "3 jobs left") + **Open** |
| `done` (human block) | ✓ Done / Concluído | `--success` 2 px solid | does not reopen on Run pipeline (10 §5.3) |
| `failed` | ✕ Failed / Falhou | `--danger` 2 px solid | the message, one line; **Retry** in the panel |
| `cancelled` | ⊘ Stopped / Parado | default dashed | what was kept ("612 of 1,240 done, can resume") |
| `output_removed` | ▢ Output deleted / Saída apagada | dotted, 60 % opacity title row | "Run it again to rebuild" |
| Invalid (draft) | ⚠ {n} issues badge (combines with any state) | issue ring on the port or node | as the editor (§3.7 there) |

Read-time thresholds (Quality, Duplicates bands) never turn a block stale (10-project-pipeline §5.2); the
panel says "Thresholds apply when read: changing them does not need a run."

### 5.2 Ports and links

The six dataset-level kinds (10-project-pipeline §2.2; no `file` kind: exported files are outputs of action
rows), each with a shape, a colour role and its name always written:

| Kind | Shape | Token (new role, aliased to an existing port colour) |
|---|---|---|
| `items` | circle ● | `--port-items` → `--port-pixels` |
| `dataset` | square ■ | `--port-dataset` → `--port-pixels` |
| `findings` | diamond ◆ | `--port-findings` → `--port-labels` |
| `metrics` | diamond outline ◇ | `--port-metrics` → `--port-labels` |
| `model` | triangle ▲ | `--port-model` → `--port-values` |
| `predictions` | square outline □ | `--port-predictions` → `--port-regions` |

- An `items` input accepts several links (union; the port label adds "(any number)").
- A `model` link bound to "current version of block X" is drawn **dashed** with a chip "current" on the edge
  (10-project-pipeline §3.19); it is not a DAG cycle.
- Incompatible drops are refused with the §3.18 reason in words (`port_kind_mismatch`: "This output is a model;
  that input takes items.").

### 5.3 Telling blocks apart (#164, second opinion F1)

- Default titles are unique: the second Import is "Import 2"; the user renames freely ("Import: site A").
- The second line shows the type and **key params** chosen by each manifest (Train: type · task · family; Split:
  train/val 80/20 · group by task; Import: target task; Predict: model or graph name), so two Train blocks differ even
  before renaming.
- Edges, the list view, the runs strip, Activity rows and live announcements all use the **title**, never the
  type alone or an id.
- Port names are translated labels (`items` → "itens", `findings` → "achados"); the kind id stays in the tooltip.

## 6. Right panel

### 6.1 Parameters tab

The schema-generated inspector of workflow-editor §6.1 (fields, help under fields, Advanced folded, Reset to
default, validation linked to fields), fed by the params JSON Schema of `GET /blocks/pipeline`, plus the block's
own extras from `frontend/src/blocks/<id>/Inspector.tsx` (10-project-pipeline §9.3). Compact header (audit I1):
title field, type line, help behind an ⓘ button. Changing a param marks the draft unsaved and, after save, the
block stale ("settings changed"). Read-time thresholds are edited on the block screen, not here.

At the end of the tab: **Next block** list (the same follow-ups as the chips, §7.2) for keyboard users.

### 6.2 Last run tab

```
│ Last run                                        │
│ ✓ Up to date · last run #4 · 25 Dec 14:02 · 38m │
│ Made m7 (current) · mAP50 0.71 (0.68–0.74)       │  block's Results.tsx body
│ on 118 images, 14 groups                         │
│ [Open model card ↗]                              │
│ ─────────────────────────────────────────────── │
│ Files of run #4                                  │
│   Input            0.2 MB   kept   [Delete…]     │
│   Output           1.9 GB   kept   [Delete…]     │
│   Temporary files  6.1 GB          [Clear]       │
│   Resume: possible from epoch 31 (needs temp.)   │
│ This block, all runs: 14.3 GB                    │
│   [Clear temporary files of all runs (11.0 GB)]  │
│ ─────────────────────────────────────────────── │
│ History (4)                                      │
│  #4 ✓ 25 Dec 14:02 · 38m · 8.2 GB          ⋯    │
│  #3 ✕ 24 Dec 09:10 · "CUDA out of memory"  ⋯    │
│  #2 ✓ 22 Dec · output deleted              ⋯    │
│  ‹ Previous  Next ›                              │
```

- **Summary**: state, run number, start time, duration; the block's own result line and link from
  `frontend/src/blocks/<id>/Results.tsx` (e.g. Quality "31 flagged: 12 blurry, 19 dark"; Split "split v3 · 868 / 248 /
  124 · no leaks"). **Stale**: why ("Annotate has 10 new labels since this run"; "the settings changed"), with
  **Run block** and **Run from here**.
- **Files of the selected run** (decision 12): Input, Output, Temporary files with sizes (`Intl` units); a resumable
  run says so.
  - **Clear** (temporary files) asks only when the run is resumable: "Clear 6.1 GB of temporary files? This run
    can no longer resume." Refused while the run is active (CL rule).
  - **Delete output files…** / **Delete input files…** (input under Advanced) opens the dependents dialog (§6.3).
- **Block total** and **Clear temporary files of all runs** (asks, lists how many runs; skips the active one).
- **History**: block runs of this block, newest first, cursor paged (10); each row: number, icon + word, time,
  duration or error, total size; `⋯`: Select run (shows its files above), Copy details, Clear temporary files,
  Delete output files, Delete input files. A row with deleted output says "output deleted".

### 6.3 Delete output files / input files dialog

```
Delete the output files of Train 2, run #4?
1.9 GB: model weights and the training report.
These use it and will need a run:
  • m7 is used by Predict "Street cams" (current model)   ✕ cannot delete: promote another version first (S2)
  • Evaluate "Compare v6 v7"                              becomes "Needs a run"
The run stays in the history with its fingerprints (lineage is kept).
                                                     Cancel   [ Delete output files ]
```

- The dependents come from the dependents endpoint ([13-slice1-contracts.md](../13-slice1-contracts.md) §7). A
  **current** model version (S2) blocks the deletion with `model_is_current` and a link **Open model versions**
  (10-project-pipeline §6.3); the danger button is disabled.
- Deleting **input** files says: "The frozen list of items of this run is deleted. Run #4 can no longer be repeated
  exactly; its output stays." (inputs are small; the dialog says the size anyway).
- After deletion: the node may turn "Output deleted"; consumers turn stale; a toast "Deleted 1.9 GB."

## 7. Interactions

### 7.1 Build

As the editor (§4 there): drag from the palette, click/Enter to add at the centre, quick add `/`, **Add after** a
selected block with auto-connect when exactly one compatible pair exists, drop a wire on empty canvas to add a
connected block, keyboard connect list, multi-select, move, delete with Undo toast, duplicate, Tidy up, undo/redo
(100 steps), local draft `vwb.pipelineDraft.<pid>`, restore banner and draft lock, leave guard, live validation
(`POST …/pipeline/validate`, 500 ms quiet), save refused while invalid (product decision Q2 of the editor),
save conflict (`409 pipeline_version_conflict`), read-only older versions (`?v=`).

### 7.2 Next chips (never templates)

- When **one block is selected** and it has a free or multi-link output, one suggested chip and **More…** appear
  under it: "Next: [Predict] [More…]" (Q4, §0).
- The list comes from the catalogue: blocks whose input kind accepts this output and that pass §3.18 for this
  node (after a foundation Train no Split is offered; after Split only traditional Train and Evaluate), ordered by a `suggested_next` hint in each manifest; **+ More** opens quick add filtered to compatible
  blocks.
- A chip adds the block to the right (24 px clear of others), connects it, selects it and opens Parameters. One undo
  step. Nothing else is added: a chip is one block, never a chain.
- Hidden in read-only, while dragging, and below 60 % zoom.

### 7.3 Open a block screen (decision 16)

- **Double-click** a node, **Open ↗** in the panel header, `O` on a focused node, or **Open** in the list view
  → `/p/:pid/blocks/:bid` (redirects to the block's default tab, 12 §5; #173). Single click only selects.
- The block screen has a back link "‹ Canvas" that returns to the same view (zoom, pan, selection from the URL).
- Opening a block whose input never ran shows the block screen's blocked card (activelabel `blockedState`):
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
| **Stop run** | bar (while active) | the whole pipeline run: waiting and running activities | — |
| **Stop block…** (one block) | panel; node menu; run row; list row; phone `⋯`; runs strip row | after the "Stop {block}?" dialog (§4.4), that block run; its downstream blocks are not started in this run | — |
| **Retry** | panel of a failed block | Run from here on it | — |

- **Saved version only** (Q1): with unsaved changes, any Run saves a valid draft as a new canvas version first,
  with no dialog; an invalid draft cannot run and its issues are shown. Every run points to a saved version.
- **Plan preview** before Run pipeline and Run from here: every block that will run, ticked, with GPU blocks,
  human waits, weights downloads and licence prompts flagged ([10](../10-project-pipeline.md) §5.1).
- **Licence and consent gates** before queueing (`licence_required`, `weights_consent_required`): a dialog with
  the licence or the weights size and licence, **Accept and run** / Cancel (activelabel `licences.py`, CL
  `weights.py`); accepting is stored in Settings → Licences and downloads.
- **Human blocks** (Review, Annotate): running one sets it to *Waiting for you*; their downstream waits, other
  branches go on (Q7 of 10-project-pipeline). The node shows **Open** and the remaining count; **Mark done** /
  **Mark reviewed** live on the block screen and in the panel.
- On start, a polite toast "Pipeline run 31 started: 4 blocks." and the runs strip expands to one line; the
  Activity drawer lists each block run as "Train · Train 2 · Street scenes" in its queue ("GPU queue"), never
  `block.train` (#149).
- **Stop dialog** (#166): the trigger says **Stop…**, the dialog "Stop pipeline run 31? Finished blocks keep their
  outputs. Running blocks stop; Train can resume from its last epoch." buttons **Keep running** · **Stop run**.

### 7.5 Live updates

SSE `block_run.updated` and `pipeline_run.updated` update node states, progress, the strip and the
panel at most every 2 s; the canvas never moves nodes or focus because of an update. A reconnect resyncs from
`GET …/pipeline/state` (replay as today).

### 7.6 URL state

As editor §4.7, with: `node=<bid>`, `panel=parameters|lastrun`, `run=<block_run_id>` (selected history row),
`strip=open`, `view=list`, `v=<n>`. Dialogs are never in the URL. Refresh restores; Back leaves the canvas.

## 8. Keyboard and screen reader

Everything in workflow-editor §8 applies (regions and F6, Tab through nodes in topological order then edges,
port navigation, connect list, shortcuts dialog `?`, list view `Ctrl/⌘+Shift+L`, reduced motion). Additions:

### 8.1 Regions

Bar (`role="toolbar"` for the edit buttons; the version picker is **outside** the toolbar, second opinion F3),
palette (`<nav>` with `h2` "Blocks"), canvas (`role="application"`, `aria-roledescription` "pipeline canvas"),
right panel (`<aside>` with `h2` "Block parameters" / "Last run" / "Project summary"), runs strip
(`<section>` `h2` "Pipeline run"). Heading outline h1 project name → h2 regions (F4).

### 8.2 Keys (canvas focus unless noted)

| Keys | Action |
|---|---|
| `O` | Open the focused block's screen |
| `Ctrl/⌘+Enter` | Run block (focused or selected) |
| `Ctrl/⌘+Shift+Enter` | Run from here |
| `Ctrl/⌘+Alt+Enter` | Run pipeline (also in the command palette) |
| `N` | Focus the Next chips of the selected block (arrows move, Enter adds, Esc returns) |
| `L` | Switch the right panel to Last run (`P` to Parameters) |

Single-key shortcuts never fire inside fields (WCAG 2.1.4) and are listed in the `?` dialog.

### 8.3 List view

Each item: heading "3. Duplicates — Duplicates, running 42 %, about 3 minutes left", then "Inputs: items from
Import: site A, Import: site B. Outputs: findings to Review." and buttons, in this order: **Open**,
**Parameters**, **Run block**, **Run from here**, **Stop block…** (only while the block has an active run),
**Last run**, **Connect…**, **Show on canvas**, **Remove**. It is a full editing and running path, and the
phone view (read-only for edits, §4.4).

Decision (design check 343): one order for the list rows, the phone `⋯` menu and the canvas run row
(`pipeline/blockActions`): look (Open, Parameters), run (Run block, Run from here, Stop block…), inspect (Last
run), then the edits, with **Remove** last. Reason: the run actions stay together next to their Stop, one
order everywhere is easier to learn than one per place, and the destructive action sits at the end, away from
the frequent ones. The built order (Remove before Show on canvas) changes only in that last point. Parameters
shows on wide screens while the canvas can be edited and opens the block screen on its Parameters tab, saving
first like Open; Tab follows the visual order and every button shows the shared focus ring.

### 8.4 Announcements (#166, second opinion F6)

One polite live region:
- pipeline run started (with block count), each block **finished, failed or waiting for you** (by title), run
  finished ("Pipeline run 31 finished: 4 up to date, 1 waiting for you.") or stopped;
- progress of a running block only at 25 / 50 / 75 %, at most every 10 s across all blocks;
- edit results as the editor (connected, added, deleted, "2 issues" only when the count changes), deletion results
  ("Deleted 1.9 GB.").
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
| `canvas.cat.data` / `curation` / `labeling` / `inference` / `datasets` / `models` | Data · Curation · Labeling · Inference · Datasets · Models | Dados · Curadoria · Rotulagem · Inferência · Datasets · Modelos |
| `canvas.empty.title` | This canvas is empty. | Este canvas está vazio. |
| `canvas.empty.body` | Start with Import: it brings images or videos into tasks and jobs. Then link the blocks you need, in the order you choose. | Comece pelo Importar: ele traz imagens ou vídeos para tasks e jobs. Depois ligue os blocos de que precisar, na ordem que escolher. |
| `canvas.empty.browse` | Browse all blocks | Ver todos os blocos |
| `canvas.next` | Next: | Próximo: |
| `canvas.nextMore` | More | Mais |
| `canvas.nextList` | Next block | Próximo bloco |
| `canvas.runPipeline` | Run pipeline | Executar pipeline |
| `canvas.runBlock` | Run block | Executar bloco |
| `canvas.runFromHere` | Run from here | Executar a partir daqui |
| `canvas.runSelected` | Run selected | Executar selecionados |
| `canvas.cancelRun` | Stop… | Parar… |
| `canvas.cancelBlock` | Stop block… | Parar bloco… |
| `canvas.stopBlock.title` | Stop {block}? | Parar {block}? |
| `canvas.stopBlock.kept` / `after` | Other blocks keep their outputs. · Blocks after it in this run will not start. | Os outros blocos mantêm suas saídas. · Os blocos depois dele nesta execução não vão começar. |
| `canvas.stopBlock.confirm` | Stop block | Parar bloco |
| `canvas.blockActions.parameters` | Parameters | Parâmetros |
| `canvas.lastRun.back` | Back to the blocks | Voltar aos blocos |
| `graph.list.from` / `to` (list rows) | {port} from {source} · {port} to {target} | {port} de {source} · {port} para {target} |
| `canvas.retry` | Retry | Tentar de novo |
| `canvas.open` | Open | Abrir |
| `canvas.back` | Canvas | Canvas |
| `canvas.runStatus` | Run {number}: {running} running · {waiting} waiting for you | Execução {number}: {running} em execução · {waiting} aguardando você |
| `canvas.runStarted` | Pipeline run {number} started: {count, plural, one {# block} other {# blocks}}. | Execução {number} do pipeline iniciada: {count, plural, one {# bloco} other {# blocos}}. |
| `canvas.runFinished` | Pipeline run {number} finished: {done} up to date, {waiting} waiting for you, {failed} failed. | Execução {number} do pipeline terminou: {done} atualizados, {waiting} aguardando você, {failed} com falha. |
| `canvas.state.neverRun` / `upToDate` / `stale` / `queued` / `waitingDeps` / `running` / `waitingUser` / `done` / `failed` / `cancelled` / `outputRemoved` | Not run yet · Up to date · Needs a run · Queued · Waiting for blocks before it · Running {percent} % · Waiting for you · Done · Failed · Stopped · Output deleted | Ainda não executado · Atualizado · Precisa executar · Na fila · Aguardando blocos anteriores · Executando {percent} % · Aguardando você · Concluído · Falhou · Parado · Saída apagada |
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
| `canvas.panel.parameters` / `lastRun` / `summary` | Parameters · Last run · Project summary | Parâmetros · Última execução · Resumo do projeto |
| `canvas.save` / `history` | Save · canvas v{n} | Salvar · canvas v{n} |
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
| `canvas.results.removed` | output deleted | saída apagada |
| `canvas.delete.outputTitle` | Delete the output files of {block}, run #{number}? | Apagar os arquivos de saída de {block}, execução nº {number}? |
| `canvas.delete.inputTitle` | Delete the input files of {block}, run #{number}? | Apagar os arquivos de entrada de {block}, execução nº {number}? |
| `canvas.delete.dependents` | These use it and will need a run: | Estes usam isto e vão precisar executar: |
| `canvas.delete.current` (S2, `model_is_current`) | {model} is the current model of {block}. Promote another version first. | {model} é o modelo atual de {block}. Promova outra versão primeiro. |
| `canvas.delete.lineage` | The run stays in the history with its fingerprints. | A execução fica no histórico com suas impressões digitais (fingerprints). |
| `canvas.delete.inputBody` | The frozen list of items of this run is deleted. It can no longer be repeated exactly; its output stays. | A lista congelada de itens desta execução é apagada. Ela não poderá mais ser repetida exatamente; a saída fica. |
| `canvas.delete.confirmOutput` / `confirmInput` | Delete output files · Delete input files | Apagar arquivos de saída · Apagar arquivos de entrada |
| `canvas.deleted` | Deleted {size}. | {size} apagados. |
| `canvas.licence.title` | Accept the licence of {family}? | Aceitar a licença de {family}? |
| `canvas.licence.confirm` | Accept and run | Aceitar e executar |
| `canvas.weights.body` | {family} downloads {size} of weights under the {licence} licence. | {family} baixa {size} de pesos sob a licença {licence}. |
| `canvas.port.items` / `dataset` / `findings` / `metrics` / `model` / `predictions` | items · dataset · findings · metrics · model · predictions | itens · dataset · achados · métricas · modelo · predições |
| `canvas.port.many` | (any number) | (qualquer quantidade) |
| `canvas.link.current` | current | atual |
| `canvas.summary.tips` | Press / to add a block, ? for the shortcuts. | Pressione / para adicionar um bloco e ? para os atalhos. |
| activity name (any block kind) | {blockType} · {blockTitle} · {project} | {blockType} · {blockTitle} · {project} |

Issue messages for the codes of [13-slice1-contracts.md](../13-slice1-contracts.md) §7 that the canvas shows
(`pipeline_cycle`, `port_kind_mismatch`, `port_single_link`, `split_no_labels`, `split_no_measure_set`,
`split_groups_incomplete`, `measure_set_mismatch`, `evaluate_no_measure_set`, `label_check_in_sample`,
`predict_no_model`, `predict_no_class_match`, `predict_too_many_items`, `licence_required`,
`weights_consent_required`, plus the run refusals `input_not_ready`, `block_run_active`, `pipeline_run_active`,
`pipeline_invalid`, `pipeline_version_conflict`) follow the editor's §7.4 pattern (what is wrong + what to do)
and are written with the backend PR that adds each code (B1, B7, B8 of the plan); the sentence of §5.2 is the
model. The retired codes `train_needs_split`, `foundation_no_split` and `label_check_geometry_only` do not appear.

## 10. Tokens

Reused: everything in workflow-editor §9 (`--canvas-dot`, `--edge`, `--node-w`, `--palette-w`, `--inspector-w`,
port colours), status roles and their `-soft` backgrounds for state chips, `--accent` for running and
selection, `--focus-ring`, `--shadow-overlay` for menus and the drawer, `--z-overlay` for the 1024–1439 drawer,
`--sidebar-w-collapsed`, `--touch`, `--dur-base`/`--ease-out`. The density tokens (`--bar-h`, `--runs-strip-h`,
`--control-h`, `--row-h`, `--port-size`) are those of [12](../12-ui-conventions.md) §3; this spec defines no
value of its own for them. Muted text uses `--text-2`.

New semantic roles (aliases, no new primitives; each passes the token contrast test):

| Token | Value |
|---|---|
| `--port-items`, `--port-dataset` | `var(--port-pixels)` |
| `--port-findings`, `--port-metrics` | `var(--port-labels)` |
| `--port-model` | `var(--port-values)` |
| `--port-predictions` | `var(--port-regions)` |

## 11. Backend

The endpoints this screen calls (block catalogue, canvas versions with validate and conflict, state of every
block, run history, run pipeline / block / from here / selected, cancel, human-block done, clear and delete
files with dependents, project-wide clear, SSE `block_run.updated` and `pipeline_run.updated`) are specified
once, with their error codes, in [13-slice1-contracts.md](../13-slice1-contracts.md) §7. The ETA from earlier
runs is computed on the client from run history (CL `train-estimate.js`, no endpoint).

## 12. Delivery

Slice S1 ([11-delivery-plan.md](../11-delivery-plan.md) §3). Frontend: the `graph/` layer F3 and F4a–F4c,
the `pipeline/` module, bus and registry F5 to F7, the canvas read-only (route, palette, nodes, list view,
phone list) F8a, editing (add, connect, delete, Next chips, validation strip) F8b and save, history and
conflict F8c, first-run cards F9, run controls with refusals and auto-save on Run and Open F10a, the plan
preview and stop dialog F10b, the Last run panel with sizes and deletions F11, the block frame and routes
with the back link and blocked card F12, navigation F19. Backend: B1 to B3 (document, registry, canvas
versions), B4a, B4b and B5 (block runs, run folders, orchestration), B8a and B8b (staleness, state, run
endpoints, SSE), B9 (run files), B11 (lazy conversion). The
minimap and level-of-detail nodes come in S3.

## 13. Reviewer checklist (designer + UX/UI)

Walked on 2026-12-28 against [12](../12-ui-conventions.md) and [13](../13-slice1-contracts.md) §7, and the
built canvas (`frontend/src/canvas/`, `layout/`, `navigation/`) at 1440, 1024 and 375 px, light and dark, en
and pt. Ticked items hold in S1; unticked items are listed with their reason (an implementation gap of the
design check, or a part §0.1 places after S1).

- [ ] The common checklist of workflow-editor §11: tokens, themes, en + pt, keyboard and URL state hold; the
      page purpose line and the stale "until saving arrives" text fail one-bar (Q6 of the design check), and
      pt port names stay English ("items", "predictions").
- [ ] At 1280 and 1024 px the canvas keeps ≥ 900 px with a block selected: fails at 1024 px (the palette starts
      open, not as a rail, and the drawer covers the node).
- [x] Newcomer path in S1: empty canvas → first-run card → block screen; Next chip "Predict" + More…; Run saves
      first; no template anywhere (decision 24).
- [ ] Two blocks of one type told apart: titles are numbered, but Predict's key-params line shows the model id
      instead of the model name (§5.3).
- [x] States use the one `StatusChip` map with icon + word (12 §1.6); "Not run yet" / "Ainda não executado".
- [x] Run block refused with `input_not_ready` names the block and offers Run from it / Show me (13 §7.1).
- [x] Stop… / Keep running / Stop run (#166).
- [ ] Stop one block (design check 343): the dialog and its Keep running / Stop block hold; the trigger still
      says **Stop…** next to the bar's **Stop…**, decided **Stop block…** (§4.4).
- [ ] Activity drawer names block runs by type, title and project (#149): the drawer still shows the raw
      activity kind.
- [x] Last run tab: files, Clear, Delete output files with dependents, block total (F11); pt plural of
      "Histórico (0 execução)" is wrong.
- [x] Double-click, Open and `O` open the block screen; "‹ Canvas" returns with `node=`.
- [ ] List view (§8.3) is a full editing and running path (design check 343, PR 340): every action is there
      with visible focus in visual order; Remove still sits before Show on canvas, and pt says "itens vai
      para" / "itens vem de" (decided "{port} para" / "{port} de").
- [ ] Phone: list with states, Run pipeline, Open and the row `⋯` (PR 340); the menu is clipped by the list
      and shows only its first item, and the Last run sheet's header scrolls away (§4.4).
- [x] No dead controls: only registered blocks in the palette (Import, Predict); no "coming soon".
- [ ] Project summary when nothing is selected (§4.5): disk only (§0.1).

## 14. Open questions

**Answers (2026-12-26).** Working proposals, open to review, unless a decision is named.

**Design check of the built slice 1 (2026-12-28).** The three sidebar points raised in PR #309 and the open
points of §0.1, each with a recommendation (working proposals, open to review):

1. **Open question: should Activity in the sidebar open the Activity drawer instead of linking to
   `/activity`?** Built: it opens the drawer, as the top bar's Activity button does, so it is never shown as the
   current page. Recommended: **keep the drawer**. Activity is workspace-wide, not a project page; the drawer keeps
   the canvas (and an unsaved draft) in place, and a newcomer gets one behaviour for both Activity buttons. The
   entry is a `button` with `aria-haspopup="dialog"`, so it must not carry `aria-current`. The drawer keeps its
   **Open the Activity page** link for the full list ([12](../12-ui-conventions.md) §5 keeps `/activity`).
2. **Open question: the phone bar shows Canvas, Data, Activity and More, and More only adds Project settings and
   repeats the other three. Should the bar show all four and drop More?** Recommended: **yes, show the four
   entries and drop More** while the project nav has four entries: four targets fit 375 px at `--touch` 44 px
   each (about 94 px per item), one tap fewer to Project settings, and no sheet that repeats the bar. Bring More
   back only when a fifth entry arrives (Models, S2); then More holds the entries the bar does not show, never a
   repeat of them.
3. **Open question: the sidebar now collapses on its own on the canvas at every width (§4.1), and on Predict's
   Prediction steps tab below 1440 px. Confirm?** Recommended: **confirm**, with two conditions that the build
   meets and that stay required: the person's own toggle wins and is remembered (`sidebarCollapsed`), and the
   collapsed rail keeps icon tooltips and accessible names. The canvas needs the width (§13: ≥ 900 px of canvas
   at 1280 px with a block selected), the 56 px rail keeps every entry one click away, and both editors behave
   alike below 1440 px. Other project pages keep the expanded sidebar.
4. **Open question: when does the right panel get its Parameters tab?** S1 builds Last run only (§0.1).
   Recommended: add **Parameters** (summary with the block's key fields, `panel=parameters|lastrun`, keys `P`
   and `L`) with the first S2 block that has parameters worth a glance from the map (Train), and until then
   keep "Open ↗" as the way to change parameters; §6.1 describes the target.
5. **Open question: when does the runs strip come?** Recommended: **S2**, with human blocks: a pipeline run
   that waits for Review or Annotate needs one visible line saying which block waits; in S1 (Import and Predict
   only) the run row text and the node states are enough.
6. **Open question: the canvas page keeps a page title "Canvas" with a purpose line above the bar**, which
   costs about 90 px of height and repeats the sidebar entry; its purpose text still says "until saving
   arrives", which is false since F8c. Recommended: follow §4.1, one bar with the project name as `h1`, and drop
   the purpose line on this route.

- **Q1** Run and Open **save a valid draft first**, with no dialog (the panel found the "Save and run" dialog a
  wall); every run still points to a saved version.
- **Q2** **Yes**: the project opens on its canvas; the Overview page is retired.
- **Q3** **Yes**: Run pipeline, Run block and Stop on a phone; editing stays on larger screens.
- **Q4** Next chips **only on the selected block**: one suggestion plus More….
- **Q5** **No labeled frames** for now.
- **Q6** **Translate** block names, with the type id in the tooltip (decision 28).
- **Q7** **Keep every run row**; files can be deleted; "Clear temporary files of older runs" per block.
- **Q8** A **minimap from 12 blocks**, with level-of-detail nodes below 50 % zoom, in slice 3.
- Decision: the control that removes a block from the canvas says 'Remover' in pt.

No question specific to this screen stays open.
