# Screen spec — Import block screen and the project-wide Data page (tasks, jobs, items, import options, measure set)

Status: **draft for review** (issue #173, pipeline redesign; design check S1 D3 on 2026-12-28, §14). Prepared
with AI assistance; every
decision here needs review before it becomes binding. It refines
[10-project-pipeline.md](../10-project-pipeline.md) §2.3 (tasks and jobs), §3.2 (Import), §6.3 (delete
buttons) and §7 (a block opens its own full screen). Decisions 4, 12, 14 and 16 of §0 are binding.

This file describes **two screens**, kept apart on purpose:

1. The **Import block screen**, opened from an Import block on the canvas: the tabs `import` (the block's
   source form, preview and Import button; this tab **is** the block's Parameters, so Import shows no
   separate Parameters tab), `tasks` and `images` (the tasks and images this block created) and the frame
   tab Runs and files. Route `/p/:pid/blocks/:bid/{import,tasks,images,files}`. Default tab: `import` until
   the block has run, then `tasks`.
2. The **project-wide Data page** (sidebar entry, no block header): every task and image of the project and
   the Measure set panel. Route `/p/:pid/data/{tasks,images,measure-set}`, default `tasks`;
   `/p/:pid/data/tasks/:taskId` (today's task URL) is kept, with no redirect.

This file also defines the **block screen frame** (§3) shared by every block screen:
[stage-curation.md](stage-curation.md), [stage-annotate.md](stage-annotate.md),
[stage-split.md](stage-split.md), [stage-train.md](stage-train.md), [stage-predict.md](stage-predict.md).
Field anatomy, dialogs, toasts, focus rules and the common checklist follow
[workflow-editor.md](workflow-editor.md) §7–§11 and are not repeated.

**Source abbreviations** (both repos Apache-2.0). **CL** = the continuous-learning repository
(github.com/karemdm/continuous-learning); `CL:JS/` = `src/continuous_learning/web/static/js/`; CL strings in
`src/continuous_learning/i18n/{en,pt}.json`; CL UX rules in `docs/UX.md`. **AL** = the activelabel repository
(github.com/karemdm/activelabel); `AL:JS/` = `src/activelabel/web/static/js/cv/`; AL strings in
`src/activelabel/i18n/{en,pt}.json`.

Routes: see the table in §5.0 (the source of truth is [12](../12-ui-conventions.md) §5).

## 0. Consolidation (2026-12-26)

After three rounds of panel review the pipeline spec was consolidated ([10](../10-project-pipeline.md) §0 decisions 22–29, [11](../11-delivery-plan.md), [12](../12-ui-conventions.md)). Where this spec disagrees with the points below, the points below win; the main contradictions are also fixed in place.

- **Measure set panel** lives on the project-wide Data page (§5.5; [10](../10-project-pipeline.md) §2.9,
  decision 23): set aside images to measure (default 20 %, at least 10 per class, whole videos, from the group
  map), add more later (append-only), list them, and show "40 of 248 labeled". Every other screen shows only a
  read-only measure-set chip that links here. The user sets the share when drawing (decision 30); images
  imported for prediction only never enter it (decision 31). Slice 2.
- **Video import shows a frame plan** before importing: sampling (by time, default one frame per second, or
  every Nth frame) → number of frames and size per video and in total (10 §2.3).
- Version 1 is single-user (decision 26): no assignee column or select, no job stage moves; a job has
  **Mark job done / Marcar job como concluído** and **Reopen job / Reabrir job**.
- **Negatives:** "Reviewed, no objects" is CL's `complete` / `absent` mark (10 §2.4).
- Words follow decision 27 and [12](../12-ui-conventions.md) §1.4: **Ignore / Ignorar**, Move to trash,
  Delete for good / Apagar de vez.
- **Import in slice 1:** a folder on the server machine (no upload, no example data yet), images and videos,
  into a new task (default name = the folder name) or, with B6b, an existing task. Annotation formats arrive
  with the slice 2 tables; their UI is described here as "from S2".
- Block states use the one map of [12](../12-ui-conventions.md) §1.6 (`StatusChip`).

## 1. What exists today

| Piece | Today (`main`, 2026-12-26) |
|---|---|
| Tasks list | `frontend/src/data/TasksPage.tsx`: table of tasks, cursor paged (`CursorPager`) |
| Task detail | `TaskPage.tsx` + `JobsSection.tsx`: jobs with stage, state, assignee, filters (audit D5: needs an Apply button, scrolls sideways on phones) |
| Import | `ImportPage.tsx`, three steps `source → settings → confirm` (`importForm.ts`): folder path, task name, job size, recursive, video `targetFps` / `everyNth` / `maxFrames` / frame format, near-duplicate distance. Backend `tasks/import_preview.py`, `import_apply.py`, `workers/import_data.py`. Always a **new** task; images only, no annotation files |
| Items | `ItemsGrid.tsx`, per task (`GET /tasks/{id}/items?job_id=`); thumbnails from `GET /items/{id}/image?size=256` (B5, built) |
| Not built | Add to an existing task, annotation import, project-wide item list, item states (ignore, trash, delete for good), delete impact, the block frame, the measure set |

Audit findings still relevant and applied here: D1 (thumbnail-first tiles, density, page size multiple of
columns), D2 (skeleton tiles), D3 (thumbnails in the import preview), D4 (show only relevant fields),
D5 (filters apply on change, stacked job rows on phones), D6 (lower case mid-sentence), D7/#139 (jobs
numbered from 1), L3/L4 (stable title, "Tasks" tab name), S1 (shared stepper and footer, #152), T3 (pt
says "task" everywhere), F9/#167 (path checked on Continue, recent folders, formats listed), X9.

## 2. Goals and personas

**Goal:** bring images, videos and annotation files into tasks split into jobs, many times, and see and
manage what is in the store, with the same flow as CL's Data page and AL's New task dialog.

| Persona | Need | Answer |
|---|---|---|
| Newcomer | "Put my folder in" | The empty screen is one drop zone and one button; defaults make a new task of 50-image jobs |
| Annotator | Split work into pieces, see progress | Tasks table with job rows: progress, "Annotate this job", Mark job done |
| Data scientist | Add a second batch to the same task, bring COCO labels (S2) | Import target "Add to an existing task"; from S2, annotation file check with class mapping (AL) |
| Expert | Fast, keyboard, big sets | Keyboard grid (CL `grid-keys.js`), paged lists, URL state, recent folders |

## 3. Block screen frame (shared by all block screens)

Every block screen uses one frame, `frontend/src/stage/BlockFrame.tsx` (12 §4; it corrects pipeline spec
§9.3, which put the frame under `canvas/`), so the block specs only describe the **Work** area.

```
┌ ‹ Canvas   [▣ Import: site A ▾]   ● Up to date · 1,240 images · 3 tasks      [Run block ▾] [⋯] ┐
│ Work tabs of the block …                         │ Parameters │ Runs and files                  │
├──────────────────────────────────────────────────────────────────────────────────────────────────┤
│ work area                                                                                        │
```

- **Back link** "‹ Canvas" returns to `/p/:pid/canvas?node=:bid` with the block selected.
- **Block switcher** (the name is a menu button): every block of the pipeline in run order with its state
  icon, so the user walks from block to block without the canvas (decision 16: the screen is the main place
  to work). `Alt+↑ / Alt+↓` go to the previous / next block in run order.
- **State chip**: the block states of [12](../12-ui-conventions.md) §1.6 (Not run yet, Up to date, Needs a
  run, Queued, Waiting for blocks before it, Running n %, Waiting for you, Done, Failed, Stopped, Output
  deleted), icon + word, never colour alone; plus the block's one key count (pipeline spec §7).
- **Run block** split button: *Run block* / *Run from here*; Cancel while running (dialog per #166: trigger
  "Stop…", dismiss "Keep running"). Human blocks replace it with **Mark done** / **Mark reviewed**.
  Disabled with the reason under it (`input_not_ready`, `block_run_active`, validation codes of
  [13-slice1-contracts.md](../13-slice1-contracts.md) §7).
- **⋯ menu**: Open on canvas, Rename block, Clear temporary files.
- **Tabs**: the block's work tabs, then **Parameters** (the block's schema inspector of workflow-editor §6.1
  at full width, plus `blocks/<id>/Inspector.tsx`) and **Runs and files** (below). Tabs are path segments
  (`/tasks`, `/images`, `/files`…); `parameters` and `files` belong to the frame. A block whose work tab
  already is its parameters form (Import's `import` tab) shows no separate Parameters tab. Arrow keys move
  between tabs (CL `pages/models.js` tablist pattern).
- **Runs and files** (decision 12, pipeline §6.3; route `/files`): table of block runs, newest first, cursor
  paged: run, started, duration, state, input / output / tmp sizes, actions **Clear temporary files** (warns
  "Resume will no longer be possible" on a resumable run), **Delete output files**, **Delete input files**
  (under Advanced; dialog lists dependents; the row stays with "Output deleted"). Footer: total of this
  block. Disabled while a run is active, with the reason. It is the one `RunsTable`; Train and Predict add
  columns to it (12 §1.7).
- **Stale banner** under the header when the block is stale (Needs a run): "Inputs or settings changed since
  the last run." followed by the reasons + Run block.
- **Blocked card** (built in slice 1): a work tab whose upstream block never ran shows "{block} has not run
  yet. Run it to see this block's data here." + **Run {block}** instead of its body; a tab that needs no input
  (an editor) is exempt. A block's own refusal (Evaluate with no measure set, Select items with no input linked)
  is a card the work tab renders itself with the shared `EmptyState`, not a frame change.
- **Measure-set chip slot** (12 §4, slice 2): the read-only `MeasureSetChip` after the key count, for the blocks
  whose registry entry asks for it (Annotate, Split, Train, Evaluate, Predict); it folds under the name at
  640–1023 px.
- **Slice 1 as built** (`stage/BlockFrame.tsx`, checked 2026-12-28): back link, switcher with `Alt+↑ / Alt+↓`,
  state chip with the one key count ("{n} items"), the canvas run controls, stale banner, blocked card and tabs
  ship. Not built yet and needed by slice 2: the ⋯ menu, the human-block controls (Mark done / Reopen in place
  of Run block), the compact one-row header for Annotate's annotator, the chip slot and a per-block key line
  (§13 Q8). The Parameters tab is read-only in slice 1 ("Parameters are read-only here for now."); a block
  whose work tab edits its params sets `ownParameters` (Import, Select items).

Breakpoints of the frame: ≥ 1024 px one header row; 640–1023 the counts move under the name; ≤ 639 the
header is two rows, tabs scroll with a fade cue (X9), Run sits in the bottom bar.

## 4. Patterns mirrored

| Source | What we take | Deviation and why |
|---|---|---|
| CL Data page (`docs/UX.md` §3.3, §3.3.1; `CL:JS/pages/data.js`, `components/data/*`) | Header context line, Import menu as primary, Trash button, report strip, tabs Tasks / Images, drop anywhere | CL's Curation tab becomes the Curation blocks; Data links to them |
| CL Import a folder (`components/data/data-import.js`, `GET /api/browse`) | Path field + Browse picker, "Keep mask images with their photos", hint "Import a labeled dataset" when subfolders exist | — |
| CL task plan line (`ui.tasks.plan.*`), `projects/tasks.py` | "N jobs of up to X images.", task never empty, name `Task <n>` unique ignoring case, ≤ 100 chars | Job size default **50** (decision 4) instead of CL's empty = one job |
| CL progress card + report (`import-card.js`, `import-report.js`, `import-session.js`) | Phases, "Canceling is safe…", counts added / duplicates / refused / ignored, "Show the new images" with a "New" badge | Progress from the activity SSE (today's `ImportProgress.tsx`), not polling |
| CL tasks table (`ui.tasks.*`, `ui.jobs.*`, `components/job-card.js`) | Columns, expanding job rows, "Show N more jobs" after 30, delete button carries the count, delete job renumbers | Adds the job's progress and Mark job done (single user, decision 26: no stage, no assignee) |
| AL tasks toolbar (`AL:JS/images/tasks_table.js`, `task_filter.js`) | Search "by name or number", progress filter, "Showing {shown} of {total}" | — |
| AL New task (`AL:JS/images/new_task.js`) | Help "A task is the batch… a job is a slice of it…", field validation copy | — |
| AL annotation import (`AL:JS/annotations/annotations.js`, `import_modes.js`, `class_map.js`; `docs/IMPORT.md`) | Check → report → choose action; format by content; class mapping table; modes merge / add / replace with a safety copy; nothing written until confirmed | One flow with image import (the Import block takes images and/or annotations, decision 4); AL keeps them in separate steps. Slice 2 (needs the annotation tables) |
| CL Images grid (`image-grid.js`, `grid/grid-*.js`, `data-sort.js`) | Toolbar order, S/M/L sizes, listbox grid with keyboard, selection bar, lightbox | Cursor pages instead of CL's 120-item window (03-architecture §4) |
| CL / AL delete (`ui.data.remove.*`; `AL web/core/dataset_usage.py`) | Radios Move to trash / Delete for good; AL delete-impact lines | Shared with Curation, see [stage-curation.md](stage-curation.md) §6.4 |

## 5. Layout

### 5.0 Routes and tabs of the two screens

| Screen | URL | Tabs |
|---|---|---|
| Import block screen | `/p/:pid/blocks/:bid/import` | **Import** (the block's source form, preview and Import button = its Parameters). Default until the block has run |
| | `/p/:pid/blocks/:bid/tasks`, `/images` | **Tasks** and **Images**: the tasks and images this block created. Default once it has run |
| | `/p/:pid/blocks/:bid/files` | **Runs and files** (frame tab, §3) |
| Project-wide Data page | `/p/:pid/data/tasks` (default), `/p/:pid/data/tasks/:taskId` | **Tasks**: every task of the project; the task detail keeps today's URL, no redirect |
| | `/p/:pid/data/images` | **Images**: every item of the project |
| | `/p/:pid/data/measure-set` | **Measure set** panel (§5.5, slice 2; the tab is absent in slice 1) |

On the Data page there is no block header and no Parameters or Runs and files tab; its **Import** button
asks which Import block to open, or adds one to the canvas. Filters, cursors and the selected item are query
parameters; dialogs are never in the URL. Old `/p/:pid/data/import` redirects to the first Import block's
`import` tab (12 §5).

### 5.1 Desktop (≥ 1024 px): Tasks

The same table serves both screens: on the block screen it lists the tasks this block created; on the Data
page every task of the project (Task filter instead of the scope line).

```
┌ frame header (block screen) ────────────────────────────────────────────────────────────────────┐
│ Import  [Tasks 3]  Images 1,240          │ Runs and files                  [Trash (4)] [Import]   │
├──────────────────────────────────────────────────────────────────────────────────────────────────┤
│ A task is a batch of images added together. It is split into jobs: smaller parts to annotate…   │ muted
│ [Search tasks by name or number ]  Progress [Any ▾]  Tasks created by this block   Showing 3 of 3 │
│ Task              Images  Jobs  Progress              Created      Actions                      │
│ ▾ Site A March     1,000   20   ▓▓▓▓░░░░ 412 of 1,000  24 Dec      Show images  ⋯               │
│    Job 1  Images 1–50   ▓▓▓▓▓▓▓▓ Done                  Show images  Annotate  Reopen job  ⋯      │
│    Job 2  Images 51–100 ▓▓▓░░░░ 21 of 50               Show images  Annotate  Mark job done  ⋯   │
│    … Show 18 more jobs                                                                          │
│ ▸ Site B           240    5    ▓░░░░░░░ 12 of 240      25 Dec      Show images  ⋯               │
│                                              ‹ Previous   Next ›                                │
└──────────────────────────────────────────────────────────────────────────────────────────────────┘
```

- **Row menu**: Rename task, Import more into this task (opens Import with the target preset), Move task to
  trash.
- **Job row**: "Job k" (from 1), item range, progress "{labeled} of {total} labeled" (images for prediction
  only are left out of both numbers, decision 31; a job holding only such images shows the badge "For prediction
  only" instead of progress and no Annotate button) or ✓ Done, **Show
  images** (Images tab filtered), **Annotate** (opens the Annotate block fed by this block at this job;
  disabled with "No Annotate block uses these items yet." and a link "Add one on the canvas"), **Mark job
  done** / **Reopen job**. A job is never removed on its own (it is a slice of its task; its images go
  through the image actions). No stage, no assignee (decision 26).
- Badges: "Upload cut off" (CL `ui.tasks.incomplete`), "Receiving images", "Video", and "For prediction only"
  (every image of the task) or "{n} for prediction only" (some of them; an import into an existing task can mix
  them, 13 §5.1). Slice 2, with #312.
- **Slice 1 as built**: job rows still show today's stage, state and filters (`data/JobsSection.tsx`); slice 2
  replaces them with Mark job done / Reopen job (decision 26, §11).

### 5.2 Desktop: Images

```
│ Task [All tasks ▾] Job [All jobs ▾] [Search by file name…] [All|Unlabeled|Labeled|Ignored ] Class ▾ │
│ Sort [Date added ▾ ↓]   Size [S|M|L]   Select all shown (120)                                    │
│ ┌──┐┌──┐┌──┐┌──┐┌──┐┌──┐┌──┐┌──┐┌──┐┌──┐  …   (square tiles, contain, outlines toggle)           │
│ Showing 1–120 of 1,240                              ‹ Previous   Next ›                          │
│ ─ selection bar (36 px, sticky): 12 selected · Open in Annotate · Move to task · Move to trash ·  │
│   Ignore  ▾ · Clear selection                                                                     │
```

- Tiles: thumbnail first (D1), name on hover/focus and as `alt`, class chip, state mark (✓ complete, half
  circle in progress, empty circle no object; CL), finding chip when curation ran ("Blurry +2", CL
  `curation-findings-view.js`), "New" badge after an import, "Measure" chip on a measure image, "For prediction
  only" mark on such an image (decision 31; icon + word in the tooltip and `alt`). Page size = 4 rows × columns
  (D1).
- **Slice 1 as built** (`data/ImagesPage.tsx`): one task at a time in a task picker, because there is no
  project-wide items route yet. Slice 2 adds that route (the measure-set members grid and Select items need it
  too), then the Task filter gains All tasks as drawn above.
- Lightbox: original, "7 of 150", size, Prev/Next, Show labels, primary **Open in Annotate**.

### 5.3 Desktop: Import tab (one form, two-column with a live plan)

This tab is the Import block's Parameters: the form below stores the block's source and options, and the
Import button runs the block (slice 1: a folder on the server machine, images and videos; no upload, no
example data yet).

```
│ 1 Source ─ 2 What to bring ─ 3 Check ─ 4 Import                       (Stepper, #152)           │
│ Source       [ D:\cams\siteA                           ] [Browse…]   Recent ▾                    │
│              Accepted: jpg, jpeg, png, bmp, tif, tiff, webp, mp4, avi, mov.  (S2: COCO, YOLO, VOC, CVAT…)│
│ Into         (•) A new task   Name [siteA        ]  Images per job [50]      (default = folder name)│
│              ( ) An existing task [Site A March ▾]  new items go into new jobs at its end (B6b)    │
│ Plan         21 jobs of up to 50 images.                                     (aria-live)          │
│ Videos       (•) By time: [1] frame per second   ( ) Every Nth frame: N [5] · at most [—] frames   │
│ Use          [ ] For prediction only  (off by default, decision 31; Check repeats it in a note)   │
│              Frame plan: 3 videos → about 1,800 frames, 410 MB     (only when the folder has videos, D4)│
│ Annotations  Found 1 COCO file (detection). [Check them]            (S2, only when found)         │
│                                                         [Back]            [Continue]            │
```

Step 3 **Check** shows the preview (today's `import_preview.py`): counts, six thumbnails or frames (D3),
disk use, duplicates by SHA; and, from S2, when annotation files were found, the AL report: matched images, images
without annotations, annotations, "Classes found" chips, problems; the class mapping table ("Classes the
project does not have", default "New class", "Match by number", "All as new classes", live summary); and the
mode fieldset "The project already has annotations" (Complete = merge, default; Add objects; Replace, with
"A safety copy is made first"). Step 4 queues the block run and shows the progress card in place.

### 5.4 Tablet (640–1023 px) and phone (≤ 639 px)

- Tablet: Tasks table hides Created; filters behind **Filters (n)** under 1100 px (CL); import form one
  column; grid 4–6 columns.
- Phone (pipeline §7 responsive bullet: data read-only except trash and restore): Tasks as stacked cards, job
  rows stacked (D5) with progress; Images 3 columns, selection bar becomes `[×] 3 selected · ⋯`; Import is
  not offered ("Import from a larger screen", the path field needs the computer's folders); the Measure set
  panel is read-only.

### 5.5 Measure set panel (project-wide Data page, slice 2)

Route `/p/:pid/data/measure-set` ([10](../10-project-pipeline.md) §2.9, decision 23). The panel is the one
place that draws, grows and inspects the measure set; every other screen shows only the read-only chip
(`pipeline/MeasureSetChip.tsx`, 12 §4) that links here. Compact, desktop:

```
│ Tasks  Images  [Measure set]                                                                      │
│ Measure set v2 · 248 images · 40 of 248 labeled · drawn 24 Dec, seed 7        ● Blind (drawn before the first label)│
│ ▓▓░░░░░░░░ 40 of 248 labeled         [ Label the measure set ]  (opens Annotate, filter "Measure set")│
│ [ Add images ]  [ Change share ]  [ Draw again ] (only while no image of the set is labeled)        │
│ Share 20 % · at least 10 per class · whole videos and groups   Per class: vehicle 120 · person 98 …  │
│ 32 images for prediction only are never in the set                                                │
│ Class [Any ▾]  [All|Unlabeled|Labeled]   ┌──┐┌──┐┌──┐┌──┐ …  (members, read-only grid, Measure chip)│
```

- **No set yet**: "No measure set yet" + body + **Draw measure set**. The draw dialog (decision 30) has a
  **Share** field (percent, default 20 %, 1–50 %) with the floor shown ("at least 10 per class"), a live preview
  "248 of 1,240 images, 14 groups", the cost said up front ("You will label about 248 images that only
  measure.", 10 §2.9) and the note on images for prediction only ("32 images for prediction only are left
  out.", decision 31). The Import report and the first opening of Annotate link here (this panel, focus on
  **Draw measure set**; dialogs are never in the URL); skipping it records the set as "not blind" when drawn
  later.
- **Change share** (decision 30) opens the same dialog with the current share. A larger share appends images
  now to reach it and makes a new version; a smaller share removes nothing and applies to images added later
  (the dialog says which, §13 Q7).
- **Draw measure set**, **Add images**, **Change share** and **Draw again** are action rows (decision 25; 11
  B12) with no owning block. The Data page has no Runs and files tab, so the panel ends with a **History**
  list: the compact `RunsTable` filtered to these actions (version, when, images added, Action chip), also
  listed in Activity (§13 Q9). Add images appends from images added since the last version, same share and rules,
  and makes measure set v3; Draw again exists only while no image of the set is labeled. Images leave the set
  only by Delete for good, which marks the version "incomplete".
- **Images for prediction only** (decision 31, `items.predict_only`, #312): never drawn, never added; the
  draw, Add images and Change share skip them and the panel says how many were left out.
- **Label the measure set** opens the Annotate block chosen by the rule of
  [stage-annotate.md](stage-annotate.md) §12 Q8, with the queue filter Measure set; with no Annotate block it is
  disabled with "No Annotate block uses these items yet." and "Add one on the canvas" (as the job row).
- **Inspect**: members grid with the Measure chip, filters by class and labeled state, click opens the
  lightbox read-only (labels are edited in Annotate under the blind rule).
- **Chip target**: the chip reads "Measure set v2 · 40 of 248 labeled" and links to this panel (it shows the
  same count in every screen that hosts it).
- Refusals in words: not enough images for 10 per class ("Class {name} has only {n} images"), no new images
  to add, active run using the set. Error codes: [13-slice1-contracts.md](../13-slice1-contracts.md) §7.

## 6. States

| State | What shows |
|---|---|
| Empty project | One dashed drop zone: "No images yet" / "This project has no images yet. Drop a folder here or choose a folder." + **Import a folder** + docs link (CL `ui.data.empty.*`) |
| Block never run (Not run yet) | The default tab is Import (the form). Tasks and Images tabs: "This Import block has not run yet." + **Set up the import** (opens the Import tab) |
| Measure set, none yet | "No measure set yet." + **Draw measure set** (§5.5) |
| Measure set, nothing to draw | Every image is ignored, trashed or for prediction only: "No image can be measured yet." + Import |
| Loading | Skeleton rows and tiles (D2, K1), counts never "(0)" (X8) |
| Importing | Progress card at the top of every tab: phase, source, bar, "{done} of {total} images", ETA when known, **Cancel import** + "Canceling is safe: the images already imported are kept." |
| Report | 40 px strip: counts with tooltips, **Show the new images**, **Details**, **Hide report**; clean reports become a toast after 10 s (CL) |
| Filter empty | "No image matches this filter." + Clear filters; search: "No image has “{query}” in its file name." |
| Busy | Task delete, move or trash refused while a run uses the task: reason in words + **Open Activity** |
| Error | Banner with the server message (codes rendered by the client, #149) + Try again |
| Not found | Block or project not found → the project-not-found page (N3) |

## 7. Interactions

1. **Import into a new task**: path → Continue (path checked here, error at the field, F9) → What to bring
   → Check → **Import {n} images**. The block's params store the source and options; the run is a block
   run (pipeline §5.4), so Run block on the frame repeats the same import (duplicates are skipped by SHA).
2. **Import into an existing task**: "An existing task" or the row menu "Import more into this task"; plan
   line "Adds 4 jobs at the end of Site A March (jobs 21–24)."
3. **Annotations only** (S2): a source with annotation files and no new images matches them to project items
   by relative name, then case-insensitive name, then file name (AL `docs/IMPORT.md`), Q5.
4. **Move to task** (CL `ui.data.task_move.*`): dialog with "A new task" or an existing one; stored job
   lengths keep the other items in their jobs (pipeline §2.3).
5. **Move to trash / Delete for good**: the shared delete dialog of [stage-curation.md](stage-curation.md)
   §6.4 (radios, impact lines, button with the count). **Trash** dialog: thumbnails, Select all, Restore
   selected (back into its job, or a new task if the task is gone, CL), Delete selected for good, Empty trash.
6. **Move task to trash** (AL + CL): "Move task “{name}” to the trash?" with the count and, when dataset
   versions use it, the AL second dialog listing versions, runs and models; button "Move task to trash, {n}
   images". The dialog also offers **Delete for good** (not the default).
7. **Mark job done / Reopen job**: one click on the job row, saved at once with a "Saved" status and an Undo
   toast; no stage moves and no assignee (decision 26).

## 8. Keyboard and screen reader

- Grid: `role="listbox"`, `aria-multiselectable`, label "Images. Use the arrow keys to move, Space to select
  and Enter to open." Arrows, Home/End, Shift+arrows, Space, Ctrl+A, Esc, Enter (CL `grid/grid-keys.js`).
- Tasks table: real `<table>` with caption; the expand button is `aria-expanded` and names the task.
- Progress card: `role="status"`, announces start, every 25 %, finish, failure only (#166 F6).
- Shortcuts by physical key (`event.code`): `g t` Tasks, `g i` Images, `g m` Measure set (Data page), `/`
  search, `?` help.
- Dialogs: Close button and Esc, focus returns to the trigger; destructive dialogs focus Cancel.

## 9. Copy (en / pt)

Keys under `data.*` and frame keys under `stage.*` stay in the global `en.json` / `pt.json` until the
second block with its own strings lands, then they move to `frontend/src/blocks/import_data/i18n/{en,pt}.json`
(12 §4); the parity test covers both. pt keeps task, job, batch, COCO, YOLO, SHA, split, SAM. ICU plurals.
State words come from the one map of 12 §1.6 (`pipeline/blockStates.ts`), not from keys here.

| Key | en | pt |
|---|---|---|
| `stage.back` | Canvas | Canvas |
| `stage.switcher` | Go to another block | Ir para outro bloco |
| `stage.run` | Run block | Executar bloco |
| `stage.runFrom` | Run from here | Executar a partir daqui |
| `stage.stop` | Stop… | Parar… |
| `stage.keepRunning` | Keep running | Continuar executando |
| `stage.tabs.parameters` | Parameters | Parâmetros |
| `stage.tabs.files` | Runs and files | Execuções e arquivos |
| `stage.files.clearTmp` | Clear temporary files | Limpar arquivos temporários |
| `stage.files.clearTmpResume` | Resume will no longer be possible. | Não será mais possível retomar. |
| `stage.files.deleteOutput` | Delete output files | Apagar arquivos de saída |
| `stage.files.deleteInput` | Delete input files | Apagar arquivos de entrada |
| `stage.files.removed` | Output deleted | Saída apagada |
| `stage.stale` | Inputs or settings changed since the last run. | As entradas ou as configurações mudaram desde a última execução. |
| `data.context` | {items, plural, one {# image} other {# images}} · {tasks, plural, one {# task} other {# tasks}} · {labeled} labeled ({share}) | {items, plural, one {# imagem} other {# imagens}} · {tasks, plural, one {# task} other {# tasks}} · {labeled} rotuladas ({share}) |
| `data.tabs.tasks` | Tasks | Tasks |
| `data.tabs.images` | Images | Imagens |
| `data.tabs.import` | Import | Importar |
| `data.tabs.measureSet` | Measure set | Conjunto de medida |
| `data.tasks.what` | A task is a batch of images added together. It is split into jobs: smaller parts to annotate one after another. | Uma task é um batch de imagens adicionadas juntas. Ela é dividida em jobs: partes menores para anotar uma depois da outra. |
| `data.tasks.scopeBlock` | Tasks created by this block | Tasks criadas por este bloco |
| `data.tasks.importMore` | Import more into this task | Importar mais para esta task |
| `data.jobs.row` | Job {n} · Images {first}–{last} | Job {n} · Imagens {first}–{last} |
| `data.jobs.annotate` | Annotate | Anotar |
| `data.jobs.markDone` | Mark job done | Marcar job como concluído |
| `data.jobs.reopen` | Reopen job | Reabrir job |
| `data.jobs.noAnnotate` | No Annotate block uses these items yet. | Nenhum bloco Anotar usa estes itens ainda. |
| `data.import.into` | Into | Para |
| `data.import.newTask` | A new task | Uma task nova |
| `data.import.existingTask` | An existing task | Uma task existente |
| `data.import.jobSize` | Images per job | Imagens por job |
| `data.import.plan` | {jobs, plural, one {One job with all # images.} other {# jobs of up to {size} images.}} | {jobs, plural, one {Um job com todas as # imagens.} other {# jobs de até {size} imagens.}} |
| `data.import.planAppend` | Adds {jobs} jobs at the end of {task} (jobs {first}–{last}). | Adiciona {jobs} jobs no fim de {task} (jobs {first}–{last}). |
| `data.import.formats` | Accepted: jpg, jpeg, png, bmp, tif, tiff, webp and videos. Copies are detected and not added twice. | Aceitos: jpg, jpeg, png, bmp, tif, tiff, webp e vídeos. Cópias são detectadas e não entram duas vezes. |
| `data.import.formatsAnnotations` (S2) | Annotations in COCO, YOLO, Pascal VOC, CVAT, MOT or class folders. | Anotações em COCO, YOLO, Pascal VOC, CVAT, MOT ou pastas de classes. |
| `data.import.videoTime` | By time: {n} frame per second | Por tempo: {n} frame por segundo |
| `data.import.videoNth` | Every {n}th frame | A cada {n} frames |
| `data.import.videoPlan` | {videos, plural, one {# video} other {# videos}} → about {frames} frames, {size} | {videos, plural, one {# vídeo} other {# vídeos}} → cerca de {frames} frames, {size} |
| `data.import.annotationsFound` (S2) | Found {count} {format} files ({task}). | {count} arquivos {format} encontrados ({task}). |
| `data.import.modeLegend` | The project already has annotations | O projeto já tem anotações |
| `data.import.modeMerge` | Complete: only images with no annotation yet get them | Completar: só imagens ainda sem anotação recebem |
| `data.import.modeAdd` | Add objects: annotated images keep theirs and get the missing ones | Adicionar objetos: imagens anotadas mantêm as suas e recebem as que faltam |
| `data.import.modeReplace` | Replace: remove the current annotations first. A safety copy is made first. | Substituir: remove as anotações atuais antes. Uma cópia de segurança é feita antes. |
| `data.import.cancelSafe` | Canceling is safe: the images already imported are kept. | Cancelar é seguro: as imagens já importadas são mantidas. |
| `data.import.showNew` | Show the new images | Mostrar as imagens novas |
| `data.empty.title` | No images yet | Nenhuma imagem ainda |
| `data.empty.body` | This project has no images yet. Drop a folder here or choose a folder. | Este projeto ainda não tem imagens. Solte uma pasta aqui ou escolha uma pasta. |
| `data.neverRun` | This Import block has not run yet. | Este bloco Importar ainda não foi executado. |
| `data.phoneImport` | Import from a larger screen: it reads folders of this computer. | Importe em uma tela maior: a importação lê pastas deste computador. |
| `data.grid.label` | Images. Use the arrow keys to move, Space to select and Enter to open. | Imagens. Use as setas para mover, Espaço para selecionar e Enter para abrir. |
| `data.selection.moveTask` | Move to task | Mover para task |
| `data.selection.trash` | Move to trash | Mover para a lixeira |
| `data.task.trashTitle` | Move task “{name}” to the trash? | Mover a task “{name}” para a lixeira? |
| `data.task.trashButton` | Move task to trash, {count, plural, one {# image} other {# images}} | Mover task para a lixeira, {count, plural, one {# imagem} other {# imagens}} |
| `data.task.deleteForGood` | Delete for good | Apagar de vez |
| `data.measure.title` | Measure set {version} | Conjunto de medida {version} |
| `data.measure.progress` | {labeled} of {total} labeled | {labeled} de {total} rotuladas |
| `data.measure.none` | No measure set yet | Ainda não há conjunto de medida |
| `data.measure.noneBody` | Set aside images to measure every model on. They are never trained on and never pre-annotated. | Separe imagens para medir todos os modelos. Elas nunca são usadas no treino nem pré-anotadas. |
| `data.measure.draw` | Draw measure set | Sortear conjunto de medida |
| `data.measure.drawPreview` | {images} of {total} images, {groups} groups | {images} de {total} imagens, {groups} grupos |
| `data.measure.add` | Add images | Adicionar imagens |
| `data.measure.drawAgain` | Draw again | Sortear de novo |
| `data.measure.drawAgainWhy` | Only while no image of the set is labeled. | Só enquanto nenhuma imagem do conjunto estiver rotulada. |
| `data.measure.label` | Label the measure set | Rotular o conjunto de medida |
| `data.measure.blind` | Blind: drawn before the first label | Cego: sorteado antes do primeiro rótulo |
| `data.measure.notBlind` | Not blind: drawn after labeling started | Não cego: sorteado depois de começar a rotular |
| `data.measure.incomplete` | Incomplete: an image was deleted for good | Incompleto: uma imagem foi apagada de vez |
| `data.measure.rule` | Share {share} · at least {floor} per class · whole videos and groups | Parcela {share} · ao menos {floor} por classe · vídeos e grupos inteiros |
| `data.measure.chip` | Measure set {version} · {labeled} of {total} labeled | Conjunto de medida {version} · {labeled} de {total} rotuladas |
| `data.measure.classTooSmall` | Class {name} has only {count} images. | A classe {name} tem só {count} imagens. |
| `data.measure.nothingToAdd` | No new images since the last measure set. | Nenhuma imagem nova desde o último conjunto de medida. |
| `data.measure.share` | Share | Parcela |
| `data.measure.shareHelp` | Percent of the images kept to measure; at least {floor} per class. | Porcentagem das imagens guardadas para medir; ao menos {floor} por classe. |
| `data.measure.cost` | You will label about {count} images that only measure. | Você vai rotular cerca de {count} imagens que só medem. |
| `data.measure.changeShare` | Change share | Mudar a parcela |
| `data.measure.shareUp` | Adds about {count} images now and makes measure set v{next}. | Adiciona cerca de {count} imagens agora e cria o conjunto de medida v{next}. |
| `data.measure.shareDown` | Removes nothing: the new share applies to images added later. | Não remove nada: a nova parcela vale para as imagens adicionadas depois. |
| `data.measure.predictOnlyOut` | {count, plural, one {# image for prediction only is left out.} other {# images for prediction only are left out.}} | {count, plural, one {# imagem só para predição fica de fora.} other {# imagens só para predição ficam de fora.}} |
| `data.measure.nothingToDraw` | No image can be measured yet. | Nenhuma imagem pode ser medida ainda. |
| `data.measure.history` | History | Histórico |
| `data.predictOnly` | For prediction only | Só para predição |
| `data.predictOnlySome` | {count, plural, one {# for prediction only} other {# for prediction only}} | {count, plural, one {# só para predição} other {# só para predição}} |

## 10. Tokens

Existing tokens only: tiles `--radius-md`, `--bg-surface-2`, selected tile accent outline + `--focus-ring`
(C3), `--border-control` for inputs, progress `--accent` on `--bg-surface-2`, report tones
`--success/-soft`, `--info/-soft`, `--warning/-soft`, `--danger/-soft`, drop veil `--bg-overlay`,
sticky bars `--z-sticky`, numbers tabular in `--font-mono`, `--touch` on phones, `--measure` for prose.
Muted text uses `--text-2` (waiting on #150 for contrast); bar and row heights use `--bar-h`, `--row-h`,
`--control-h` of 12 §3; overlays `--shadow-overlay`. No new token.

## 11. Delivery

Slices and PR ids are those of [11-delivery-plan.md](../11-delivery-plan.md); endpoints and error codes are in
[13-slice1-contracts.md](../13-slice1-contracts.md) §7 and are not listed here.

- **S1:** block frame and routes F12 (with `RunsTable` F11 for Runs and files); Import block screen F13a (`data/`
  import pieces move into `blocks/import_data/`; tabs Import, Tasks, Images; video frame plan; redirect)
  and the project-wide Data page F13b; Import services B6a (new: folder source, images and videos, new task, frame sampling by time)
  and B6b (existing task). Rename task is the only task action in S1.
- **S2:** item states (`item_states`), so Move to trash, Restore and Delete for good for images and tasks,
  with `ImpactDialog` (12 §4) and the delete impact; job Mark done / Reopen job.
- **S2:** Measure set panel (§5.5; action rows B12 and the S2 `dataset_versions` tables), annotation import
  (report, class mapping, modes).

## 12. Reviewer checklist

- [ ] Common checklist of workflow-editor §11 (1440 / 1024 / 800 / 375, 320 px reflow, tokens, themes,
      en + pt, keyboard, screen reader, reduced motion, URL state).
- [ ] Two imports into new tasks, then one into an existing task: jobs continue at its end, numbered from 1.
- [ ] Import a COCO file into images already imported: report, mapping, Complete mode skips annotated images.
- [ ] Cancel an import mid-way: imported images stay, the task is not empty or is removed if empty.
- [ ] Move an item to trash, restore it into its job; delete for good shows the impact lines first.
- [ ] Block switcher reaches every block by keyboard; Back returns to the canvas with the block selected.
- [ ] Runs and files: clearing tmp of a resumable run warns; deleting output files lists their dependents.
- [ ] An Import block never run opens on the Import tab; after a run it opens on Tasks; the Import block shows
      no Parameters tab; `/p/:pid/data/tasks/:taskId` still opens a task.
- [ ] A video folder shows the frame plan (default one frame per second) before Import.
- [ ] Measure set (S2): draw, add images (new version), "40 of 248 labeled" matches the chip elsewhere, Draw
      again disappears after the first label.

## 13. Open questions

**Answers (2026-12-26).** Working proposals, open to review, unless a decision is named.

- **Q1** Default job size **50**; empty still allowed and means one job (decision 4).
- **Q2** Annotation files over annotated images default to **Complete (merge)**; Replace always makes a safety
  copy.
- **Q3** **Yes**, Move to task; new items go into new jobs at the end of the target.
- **Q4** **Yes**: one delete dialog with Move to trash (default) and Delete for good, both with the impact
  preview.
- **Q5** **An Import run with annotation files only** (S2) matches them by name across the project; no new task.
- **Q6** **Yes** (decision 31, 10 §0): Import has a "for prediction only" option, off by default, in What to
  bring (§5.3); those images only receive predictions and stay out of the measure set and out of Annotate's
  queue (13 §5.1).

**Design check S1 D3 (2026-12-28).** Each finding below is fixed in place above; the recommended answers are
what the spec now says, open to review.

- **Q7** Open question: decision 30 says changing the share makes a new version that only grows; what does a
  smaller share do? Recommended: it removes nothing (the set only grows) and applies to images added later; a
  larger share appends now. The dialog says which (`data.measure.shareUp` / `shareDown`).
- **Q8** Open question: the frame shows one key count rendered as "{n} items"; blocks need their own words
  ("28 images left", "248 measure images"). Recommended: an optional key-line formatter in the block's
  registry entry, defaulting to "{n} items"; added once with the other slice 2 frame pieces (§3).
- **Q9** Open question: the measure-set action rows have no owning block, so no Runs and files tab lists them.
  Recommended: a History list at the end of the panel (compact `RunsTable` filtered to the measure-set
  actions) plus Activity; their files are removed like any run's (decision 12).
- **Q10** Open question: should task and image lists mark images for prediction only (#312 asks the specs)?
  Recommended: yes: a "For prediction only" badge on the task row (all of it) or "{n} for prediction only"
  (part of it), a mark on the tile, and job progress counting only the images Annotate receives.

## 14. Design check (S1 D3, 2026-12-28)

Scope: the measure-set panel (§5.5) and the parts of this file that slice 2 builds on (frame §3, Tasks, Images).
Walked against [12](../12-ui-conventions.md), decisions 23, 30 and 31 and the slice 1 code (`BlockFrame`, tabs,
canvas, Data page with Tasks and Images, sidebar Canvas · Data · Activity · Project settings), as a newcomer and
as an expert. AI-assisted; human sign-off is the last item.

- [x] Words of 12 §1: measure set / "conjunto de medida", removal ladder (Ignore, Move to trash, Delete for good),
      "Mark job done", version names prefixed (measure set v2).
- [x] State words from 12 §1.6 through `StatusChip`; Blind / Not blind / Incomplete are icon + word.
- [x] Components of 12 §4: `MeasureSetChip` linking here, `ThumbnailGrid`, `RunsTable` (compact, History),
      `ImpactDialog`.
- [x] Routes of 12 §5: `/data/measure-set` added in S2, absent in slice 1 (matches `data/DataTabs.tsx`).
- [x] Decision 23: one set, append-only, whole videos and groups, Draw again only before the first label.
- [x] Decision 30: Share field in the draw dialog and Change share (added; Q7).
- [x] Decision 31: images for prediction only never drawn, counted out of job progress, marked in lists (added;
      Q10, #312).
- [x] Fits the slice 1 code: frame pieces as built recorded in §3 with what slice 2 adds; Images one task at a
      time until the project-wide items route; job rows still on today's stages until S2.
- [x] Action rows have a visible home (History, Q9).
- [x] Cost said up front in the draw dialog (10 §2.9, added).
- [x] en + pt for every new string (share, cost, history, prediction-only badges).
- [x] Newcomer: one Draw button with the share, the cost and a preview before anything is written.
- [x] Expert: seed, group count, per-class counts, version history.
- [ ] Human sign-off by the designer and the UX/UI reviewer.
