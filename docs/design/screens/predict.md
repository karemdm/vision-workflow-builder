# Screen spec — Predict (batch)

Status: **draft for review** (issue #65). Prepared with AI assistance; every decision here needs human
review before it becomes binding. It refines [01-product.md](../01-product.md) §3 (route
`/p/:pid/deploy/predict`, "Batch prediction; full-image result + report per region") and §4 (activities,
cancel and resume), [02-workflow-engine.md](../02-workflow-engine.md) §5 (Predict: queued, partial results,
cancellable, resumable per item) and [03-architecture.md](../03-architecture.md) §4 (cursor pagination
everywhere). Field anatomy, dialogs, toasts, focus and the common checklist follow
[workflow-editor.md](workflow-editor.md); the model chooser of Detect is in [model-picker.md](model-picker.md)
and is not repeated here (Predict runs a saved workflow, whose models are already chosen).

Route: `/p/:pid/deploy/predict` (tab **Predict (batch)** of the *Deploy* page; the other tab is Export).
pt: "Predizer (lote)", "predição" (the words already in `pages.deployPredict`).

## 1. What exists today (backend and frontend)

Read from the code on `main` (2026-12-26). The spec builds on this and names every change it needs in §10.

| Piece | Today |
|---|---|
| Run service | `tasks/workflow_runs.py`: `submit_workflow_run(runner, session, blobs, project_id, version_number, item_ids, priority)` builds the worker input (canonical document + hash, class catalog, models via `run_models`, items with blob paths) and queues a `workflow.run` activity on the `cpu` queue. 1 to `MAX_ITEMS_PER_RUN` = 10,000 item ids, all from the project. Stored params are only `{workflow_version, item_count}`; the large input goes to `input.json` in the activity folder. |
| **HTTP route to start a run** | **None.** `submit_workflow_run` is called by tests only. |
| Worker | `workers/run_workflow.py`: one atomic file per item, `results/<item_id>.json` (`status` done/failed, `seconds`, `outputs` of the last nodes, `files`, `trace` per node with status, time, `skipped_by`, counts, `error`). Resume level `exact`: a resumed run skips every item already `done` for the same workflow hash and retries failed ones. Cancel file polled between items. One `item` message per item, which the runner publishes as an SSE `log` event `{level: "item", item_id, message}`. |
| Output block files | `workers/report_export.py`, written only when the workflow has an **Output** block: `<item_id>.report.json` (regions in original coordinates with `class_name`, RLE masks, `skipped_inputs`, `skipped_nodes`), `<item_id>.report.csv` (columns `region_id, source, source_node, source_block, class_id, class_name, score, x0, y0, x1, y1, track_id, labels, mask_area`, UTF-8 with BOM, formula cells defused) and `<item_id>.overlay.png` (full image, masks at 45 % opacity, boxes, captions "vehicle 0.91 > truck 0.84"). Overlay colours come from a fixed 10-colour palette hashed by class id, not from the project class colours. |
| Report rows | `workflow/blocks/output.py`: one row per region, `region_id` (`r-` + 12 hex, stable for the same input, `region_ids.py`), `source` (input port: `detections` or `instances`), `source_node` and `source_block` (the node and block ref that produced it, `null` when unknown), `class_id`, `score`, `box`, `track_id`, `labels` (second-stage `{class_id, score}` from Attach labels), `mask` (RLE over the whole image or `null`). Masks are re-projected through the transform chain (`workflow/masks.py`). |
| Finaliser | `finalise_workflow_run` runs **only when the worker says done**: counts, up to 20 `failed_items`, `skipped_nodes`, `results` folder name. There is no results table: the files are the stored result. |
| Activities API | `GET /activities` (filters `status`, `queue`, `project_id`; **no `kind` filter**), `GET /activities/{id}`, `POST …/cancel`, `PATCH …/position`, `POST …/resume` (interrupted, or cancelled when the kind keeps progress: `workflow.run` does), `POST …/discard`. SSE at `/api/v1/events` with replay. |
| Item images | **No endpoint serves an item image.** `frontend/src/data/dataApi.ts` `itemImageUrl()` is a seam that returns `null`; the Items grid shows a placeholder icon. |
| Items | Listed per task (`GET /tasks/{id}/items?job_id=`), cursor paged; `kind` image or frame, frames carry `video_id`, `frame_index`, `timestamp_seconds`. No project-wide item list. |
| Frontend | `deployPredict` is a `PlaceholderPage` (route, tab and the en/pt title, purpose, empty text and "Predict" action exist). Activity drawer, `CursorPager`, `ItemsGrid`, `Dialog`, `Badge`, `Tabs`, `EmptyState` exist and are reused. |

## 2. Goals and users

**Goal**: run a saved workflow over many images or video frames, watch results arrive, stop and continue
without losing work, then look at each image with every region drawn on it and read, for each region,
which block found it and what the later blocks said about it, and take the results away as files.

| User | Need | Design answer |
|---|---|---|
| Newcomer | "Run my workflow on this task" without learning activities | One form: what to run on, which workflow version (latest preselected), **Predict**. Results open on the same page |
| CV engineer | See why a region is there: detector, tile, crop, classifier, gate | Per-region report with source block, cascade labels, skipped gates and the per-item trace (block times) |
| Data scientist | Counts per class, failed items, an export to analyse elsewhere | Run summary with counts per class, filter by status and class, CSV and JSON for the whole run |
| Operator on a long batch | Cancel at lunch, continue later; a crash must not lose hours | Cancel keeps finished items; **Resume** continues where it stopped (worker resume level `exact`) |
| Keyboard / screen-reader user | Same power | Results list as a grid of buttons, region report as a real table linked to the image, every overlay fact also in text |

Not goals of #65: running an unsaved draft (that is Test on a sample, #64), writing predictions as
suggestions to review (Pre-annotation, 01-product §3.2), trained or foundation models (no backend yet),
live camera streams, tracking and line counts on video (catalog phase 2), comparing two runs.

## 3. Patterns from other tools (adapted, not copied)

| Tool | What it does | What we take / avoid |
|---|---|---|
| Roboflow Batch Processing ([docs](https://docs.roboflow.com/deploy/batch-processing), [run from the app](https://docs.roboflow.com/deploy/batch-processing/run-from-the-app)) | A saved Workflow runs as an asynchronous job over stored images or videos (videos sampled to a frame rate); results are downloaded when the job ends | Take: a batch is a job over saved data with a saved workflow; video = its frames. Avoid: results only as a download at the end; ours are visible per item while the run goes on |
| Roboflow Workflows editor preview | Running a workflow on one image shows the visualised image next to the JSON of each output | Take: the full image with the drawing, and the structured data beside it. Avoid: raw JSON as the main view; we show a table and keep JSON for Copy details |
| LandingLens Deploy page ([cloud deployment](https://landinglens.docs.landing.ai/cloud-deployment), [historical data](https://landinglens.docs.landing.ai/historical-data)) | Images sent for inference are listed on the Deploy page with their predictions; a click opens the image with the overlay; images without predictions show no overlay | Take: a browsable gallery of past results per run, a detail view per image, an explicit "nothing found" state that is not an error |
| Azure Custom Vision Quick Test ([test your model](https://learn.microsoft.com/azure/ai-services/custom-vision-service/test-your-model)) | One image in, the predictions below it as a table of tag and confidence; a threshold slider hides low-confidence results | Take: a region table under or beside the image; a **display-only** score filter (Q6) that never re-runs the model. Avoid: one image at a time as the only mode |
| CVAT automatic annotation ([docs](https://docs.cvat.ai/docs/annotation/auto-annotation/automatic-annotation/)) | A model is run over a whole task as a background request with a progress bar and a cancel; results land in the task | Take: scope = a task (or a job), progress and cancel in the shared activity queue. Avoid: writing straight into labels; Predict never changes labels |

## 4. Layout

The page has two levels, both in the URL (01-product §3: refresh restores, Back returns):

- `/p/:pid/deploy/predict` — **Runs**: the new-run form and the paginated list of past runs.
- `/p/:pid/deploy/predict/runs/:runId?status=&class=&cursor=&item=&region=` — **Run detail**: progress,
  summary, the paged results grid and the result viewer of the selected item. `runId` is the activity id.

### 4.1 Desktop (≥ 1024 px): Runs

```
┌ Deploy ───────────────────────────────────────────────────────────────────────────────────┐
│ [Predict (batch)]  Export                                                                 │ tabs
├───────────────────────────────────────────────────────────────────────────────────────────┤
│ New prediction                                                                            │ card
│  Run on      (•) A task  [ March import (1,240 images) ▾ ]                                │
│              ( ) A job   [ March import · job 3 (50) ▾ ]                                  │
│              ( ) Items I chose   Choose items… (0 chosen)                                 │
│  Workflow    [ Version 7 (latest) · saved 24 Dec ▾ ]  Open in editor ↗                    │
│              Slice → Detect → Stitch → Crop → Classify → Attach labels → Output           │ mini path
│  Priority    [ Normal ▾ ]                                                                 │ Advanced, closed
│  1,240 images · CPU queue · results are kept per image, you can stop and continue.        │
│                                                                    [ Predict ]            │ primary
├───────────────────────────────────────────────────────────────────────────────────────────┤
│ Runs                                                         Sort [Newest ▾]              │
│ ● Running  March import · v7     612 / 1,240  ▓▓▓▓▓▓░░░░  ETA 8 min   [Cancel]            │ rows are links
│ ⏸ Stopped  Night cam · v6        300 / 2,000  kept, can continue      [Resume]            │
│ ✓ Done     Street set · v6       500 / 500 · 3 failed · 4,812 regions  24 Dec 10:42       │
│ ✕ Failed   Street set · v5       "Model not found"                    [Copy details]      │
│                                        ‹ Previous   Next ›                                │ CursorPager
└───────────────────────────────────────────────────────────────────────────────────────────┘
```

- **Run on** — radio group, three scopes (Q1 for a folder outside the project):
  - *A task*: a searchable select of the project's tasks (paged, `GET /projects/{pid}/tasks`), label shows
    the item count; video tasks show "video · 1,800 frames".
  - *A job*: task select then job select (`GET /tasks/{id}/jobs`), for a 50-item check.
  - *Items I chose*: **Choose items…** opens the item picker dialog (reuse `ItemsGrid` + `CursorPager`,
    multi-select with a "Select this page" checkbox, task filter, the count of chosen items always visible);
    at most 10,000 (the server limit), the dialog says so when reached.
- **Workflow** — select of saved versions (`GET …/workflow/versions`, paged, newest first); the latest is
  preselected and marked. A one-line mini path of the version's blocks in run order (names from the block
  catalog) tells the user what will run. Q7 asks whether older versions are offered at all.
- The line above the button states count, queue and the resume promise in plain words. The queue is the
  one the server will choose (today always CPU).
- **Predict** is disabled with the reason under it when: no scope chosen, the workflow has no saved
  version (link "Open the editor"), the version has no Output block (Q2), or a model of the version is
  missing (`model_not_found`, link to Models).
- **Runs** list: the project's `workflow.run` activities (needs the `kind` filter, §10 B2), newest first,
  cursor paged (25 per page). Each row: status word with icon, scope label, version, progress or totals,
  time; one action that fits the state. The row is a link to the run detail.

### 4.2 Desktop (≥ 1024 px): Run detail

```
┌ ‹ Runs   March import · workflow v7                                ● Running  612 / 1,240  │
│ ▓▓▓▓▓▓▓▓▓▓▓▓▓░░░░░░░░░░░  49 % · ETA 8 min · CPU queue        [Cancel]  [Export ▾]        │
│ 598 done · 14 failed · 5,903 regions: vehicle 4,211 · person 1,692        How it ran ▸    │ summary
├──────────────────────────────┬────────────────────────────────────────────────────────────┤
│ Status [All ▾] Class [Any ▾] │  ‹ Prev   street_041.jpg  (612 of 1,240)   Next ›          │ viewer header
│ ┌────┐┌────┐┌────┐┌────┐     │ ┌────────────────────────────────────────────────────────┐ │
│ │img ││img ││img ││ ⚠  │     │ │                                                        │ │
│ │ 12 ││  3 ││  0 ││fail│     │ │        full image, regions drawn on it                  │ │
│ └────┘└────┘└────┘└────┘     │ │   ┌──────┐ vehicle 0.91 › truck 0.84                    │ │
│ ┌────┐┌────┐┌────┐┌────┐     │ │   │  ▒▒  │                                              │ │
│ │ …  ││ …  ││ ◌  ││ ◌  │     │ │   └──────┘                                              │ │
│ └────┘└────┘└────┘└────┘     │ └────────────────────────────────────────────────────────┘ │
│ ◌ = not run yet              │  [Fit] [100 %] [−][+]  Boxes ☑ Masks ☑ Labels ☑  Opacity ─●─│ toolbar
│                              │  Hide below score [0.00 ─●──── ]   (display only)           │ Q6
│   ‹ Previous   Next ›        │ ┌ Regions (12) ────────────────────────────────────────────┐│
│   items 601–650 of 1,240     │ │ #  Class    Score  Found by            Labels      Mask   ││ table
│                              │ │ 1  vehicle  0.91   Detect vehicles     truck 0.84  1,204 ││
│                              │ │ 2  person   0.77   Detect vehicles     —           —     ││
│                              │ │ …                                                       ││
│                              │ │ Skipped: Classify — skipped by Condition "big enough"   ││
│                              │ └─────────────────────────────────────────────────────────┘│
│                              │  Item trace ▸ (block times)     Copy details               │
└──────────────────────────────┴────────────────────────────────────────────────────────────┘
```

- **Header**: back link, scope label and version (links to the editor at `?v=`), status word, progress
  bar with fraction, ETA and queue, the action of the state (Cancel / Resume / Retry), **Export** menu
  (§5.6). Progress and counts update from SSE.
- **Summary line**: done, failed, regions and the top classes by count ("+3 more" expands). **How it ran**
  opens a panel: workflow hash (short), models used (name, short hash), started, finished, time per image
  (median), skipped node runs.
- **Results grid** (left, 360 px, `--inspector-w`): one tile per item **in run order** (the order the
  scope gave), 50 per page, cursor paged (§10 B3). Tile: thumbnail (the item image, §10 B5), name on hover
  and to screen readers, a corner badge with the region count, a status mark for failed (⚠ + word in the
  name) and not-run-yet (◌, dimmed). Frames show "frame 120 · 0:04". Filters: Status (All · With regions ·
  Nothing found · Failed · Not run yet) and Class (any project class: items with at least one region of it).
  Filters and cursor live in the URL.
- **Result viewer** (right): the selected item (`?item=`). Prev/Next follow the filtered order across pages
  (the next page is fetched when needed). The image is drawn in the page (§6), not the overlay PNG, so
  regions can be hovered, selected and toggled; the PNG stays available in Export for sharing.
- **Region table** under the image, linked both ways with the drawing (§6.3).

### 4.3 Tablet (640–1023 px)

- Runs: same, the form fields stack (label above control), the runs list shows status, scope and totals
  on two lines.
- Run detail: the results grid becomes a horizontal strip of 96 px tiles above the viewer (scrolls
  sideways, the pager at its end); filters fold into a **Filters** button with a popover. The region table
  goes under the image, full width. Touch targets 44 px (`--touch`); pinch zoom and two-finger pan on the
  image; a tap on a region selects it.

### 4.4 Phone (≤ 639 px)

Predict is reachable from **More** (01-product §2: 4-item bottom bar). It works fully on a phone, because
starting, watching, cancelling and reading results are light tasks:

- Runs: the form as one column; the item picker opens full screen; the runs list as cards.
- Run detail: header and progress; a **Results** list (one row per item: thumbnail 56 px, name, count,
  status) paged; tapping a row opens the item as a full-screen view with the image (fit, pinch zoom) and
  the regions as a list of cards ("1 · vehicle 0.91 · found by Detect vehicles · truck 0.84") under it.
  Overlay toggles in a bottom sheet. Back returns to the same page of the list.

## 5. Interactions

### 5.1 Start a run

1. Choose the scope and the version; the summary line updates (count from the task, job or selection).
2. **Predict** sends one request (§10 B1). On 202 (accepted) the page goes to the new run's detail
   (`/runs/:runId`), a polite toast says "Prediction queued: 1,240 images.", and the Activity drawer shows
   it as "Predict · March import" in the CPU queue.
3. Errors keep the form as it was and show the message under the button (`model_not_found` with **Open
   Models**, no Output block, too many items, item no longer in the project). A double click sends one
   request (the button is busy while waiting).

The last scope and version used are remembered per project (local storage), not the item selection.

### 5.2 Watch it run (partial results)

- The worker writes one result file per item and the runner publishes an `item` event per item. The
  detail page listens to SSE for this activity: progress, counts and the summary update at most every 2 s;
  the open page of the results grid refreshes its tiles in place (a ◌ tile becomes a thumbnail with its
  count) without moving focus or scroll. Other pages are fetched fresh when visited.
- Items are listed in run order from the start (not-run-yet tiles included), so the grid does not reflow
  as results arrive.
- Any finished item can be opened and exported while the run continues.

### 5.3 Cancel and resume

- **Cancel** opens a confirm (01-product §4: long activities ask): "Stop this prediction? The 612 images
  already done are kept. You can continue later from image 613." Cancel · **Stop prediction**. While the
  worker finishes its current item the status reads "Stopping…" and the button is disabled.
- A cancelled run shows **Resume** (header and runs list). Resume calls `POST /activities/{id}/resume`;
  the activity goes back to its queue at its former position; done items are skipped by the worker
  (same workflow hash), failed items are tried again. The page says "Continuing: 628 images left."
- **Interrupted** (server or machine stopped): the same Resume plus **Discard** ("Discard keeps the 612
  results already written but the run will not continue."). Never auto-resume (01-product §4).
- Waiting runs show **Cancel** and, in the Activity drawer, the existing Move up/down.

### 5.4 Browse results

- Click / Enter on a tile opens it in the viewer and sets `?item=`. ←/→ (focus in the viewer) or the
  Prev/Next buttons move through the filtered results; at a page edge the next page loads and focus
  stays in the viewer.
- Changing a filter resets the cursor and keeps the item open if it still matches, otherwise opens the
  first match.

### 5.5 Inspect one item (cascade report)

- Hovering a region on the image highlights its row and the reverse; clicking selects it (`?region=`),
  draws it on top with a thicker outline and scrolls its row into view.
- **Found by** is the node label of `source_node` in this run's workflow version (fallback: the block name
  of `source_block`, then "Unknown block"). When the region came from tiles it reads "Detect vehicles (tiles,
  merged by Stitch)" when the trace shows a Stitch between them; the raw ids stay in Copy details.
- **Labels** lists the second-stage classes from Attach labels, best first, as "truck 0.84"; more than two
  fold into "+2". On the image the caption is "vehicle 0.91 › truck 0.84" (same order as the overlay PNG).
- **Skipped** lines come from `skipped_nodes` and `skipped_inputs`: "Classify — skipped by Condition "big
  enough"". A skip is information, never an error (02-workflow-engine §5).
- **Item trace** (collapsed): the blocks in run order with status, time and counts (reuse the strip of
  workflow-editor §6.3), so a slow or empty block is visible.
- **Copy details** copies the item's result JSON (status, trace, error, the report without mask counts) for
  bug reports; masks are left out to keep it small.
- Region table: sortable by #, class, score (client side, the item's report is one file). More than 100
  regions: paged 100 per page inside the table (Previous/Next), the image still draws all of them.

### 5.6 Export

**Export ▾** in the run header:

| Entry | What it gives | Source |
|---|---|---|
| Results as CSV (whole run) | One CSV, the report columns of `report_export.py` with `item_id`, `source_name`, `frame_index`, `timestamp_seconds` in front | §10 B4 |
| Results as JSON Lines (whole run) | One line per item: result status, trace summary, regions (masks as RLE) | §10 B4 |
| This image: CSV · JSON · overlay PNG | The three Output block files of the selected item | existing files, served by §10 B3 |

While running, the whole-run exports contain the items done so far and the menu says "Includes the 612
images done so far." Downloads are plain links (the browser saves them); no dialog. Q4 asks about a ZIP
of overlays.

## 6. The result on the full image

### 6.1 Drawing

- The original image (oriented as the worker read it) fills the viewer at **Fit**; zoom 10 %–800 % with the
  wheel + Ctrl, the buttons, or `+`/`−`; pan by drag or arrow keys when zoomed. Zoom and pan are local (not
  in the URL).
- One SVG layer over the image for boxes and captions (crisp at any zoom); one canvas layer for masks
  (RLE decoded in the browser once per item, tinted, `opacity` from the slider, default 45 % as the PNG).
- Colour per class: the project class colour when set (`GET …/classes` gives `color`), else a stable
  colour from the class id. Q3: the overlay PNG uses its own palette today, so the download and the screen
  may differ.
- Boxes: 2 px stroke plus a 1 px dark/light halo so they read on any image in both themes; the selected
  region 3 px and on top. Captions in a filled tag of the class colour with text in the contrasting colour
  (computed, ≥ 4.5:1), placed above the box, inside when the box touches the top edge.
- Toggles **Boxes**, **Masks**, **Labels** (captions) and **Opacity** apply to the viewer only and are kept
  per browser.
- **Hide below score** (Q6, display only): hides regions under the value on the image and dims their rows
  ("hidden by the score filter"); the files and exports are not changed. Default 0.

### 6.2 Nothing found, failed, not run

| Item state | Viewer |
|---|---|
| Done, regions | image + drawing + table |
| Done, no region | image without drawing; note "Nothing found in this image." and the skipped lines if any (a gate can explain the emptiness) |
| Failed | image; error banner "This image failed: {message}" with the code, **Copy details**; no table |
| Not run yet | image dimmed; "Not run yet." (during a run: "Waiting in this run.") |
| Result files missing (folder cleaned or moved) | "The results of this image are no longer on disk." (Q5) |
| No Output block in this run's version (if Q2 allows it) | image; "This workflow has no Output block, so there is no report. Block counts:" + the trace |

### 6.3 Region table and image linked

- Table `caption` "Regions in {image}". Columns: `#` (1-based, in report order), Class, Score (2 decimals,
  `tabular-nums`), Found by, Labels, Mask (pixel area or "—"). The region id is in a tooltip and in Copy
  details, not a column (too long for people).
- Row focus and image selection are the same state; Enter on a row selects the region and pans it into
  view when zoomed in.

## 7. States of the page

| State | Runs | Run detail |
|---|---|---|
| Loading | form skeleton, 3 skeleton rows | header skeleton, 12 skeleton tiles, viewer skeleton |
| No saved workflow version | form with Workflow empty: "Save a workflow version first." **Open the editor**; Predict disabled | — |
| No items in the project | Run on empty: "Import images or videos first." **Import**; Predict disabled | — |
| No runs yet | list empty state: "No predictions yet. Choose what to run on and press Predict." | — |
| Waiting | row "Waiting · position 2 in the CPU queue" | header "Waiting in the CPU queue (position 2)"; all tiles ◌ |
| Running | progress row | as §4.2, live |
| Stopping | "Stopping…" | header "Stopping after the current image…"; Cancel disabled |
| Cancelled (keeps results) | "Stopped · 612 / 1,240 kept" **Resume** | banner info "Stopped. 612 images are done and kept." **Resume** |
| Interrupted | "Interrupted" **Resume** · **Discard** | banner warning with the same actions |
| Done | totals and failed count | summary; banner success only when it just finished on this page ("Finished: 1,240 images in 21 min.") |
| Done with failed items | "3 failed" link → filter Failed | summary shows "3 failed" as a link to the Failed filter |
| Run failed (whole activity) | "Failed" + message, **Copy details**, **Retry** (new run, same scope and version) | banner danger with the message; results already written stay browsable |
| Run not found / other project | — | the 404 pattern ("This prediction does not exist.") with **Back to runs** |
| Workflow version newer than the run's | — | note "This run used version 6; the latest is 7." (information, no action) |
| Load error | inline "Could not load the runs." **Try again** | inline per region (grid, viewer) with **Try again** |
| Offline / SSE lost | — | the existing reconnect banner; progress resyncs on reconnect (replay) |

## 8. Keyboard and screen reader

- Regions: page header, New prediction (form), Runs (list); on detail: run header, Results (grid), Result
  viewer, Regions table. F6 / Shift+F6 cycle regions (same as the editor, workflow-editor §8.1).
- Form: native radios and selects; the item picker dialog follows the Dialog pattern (focus trap, Esc,
  focus returns to **Choose items…**); its tiles are checkboxes with the item name as label.
- Results grid: a `list` of buttons in a roving tab stop (one Tab stop, arrows move, Home/End); each
  button's name: "{name}, {count} regions" / "{name}, failed" / "{name}, not run yet", with
  `aria-current` on the open item.
- Viewer: the image is a `figure` with `figcaption` "{name}: {count} regions: {top classes}". Each drawn
  region is focusable only through the table (the SVG is `aria-hidden`), so the screen reader reads facts
  once. ←/→ previous/next item; `+`/`−`/`0` zoom/fit; `B` `M` `L` toggle boxes, masks, labels (listed in
  the shortcuts dialog, ignored while typing).
- Live: one polite live region for progress ("612 of 1,240 done"), at most every 10 s and at start, stop
  and end; failures of single items are not announced one by one (the count is).
- Nothing relies on colour: status icons with words, failed tiles with ⚠ and the word, classes named in
  captions and rows. Focus ring `--focus-ring` everywhere; reduced motion: no animated progress stripes,
  zoom without easing.

## 9. Copy (en / pt)

pt keeps English technical terms (workflow, score, CSV, JSON, PNG, overlay, ETA, hash) and says "bloco".
Keys live under `predict.*` in `frontend/src/i18n/locales/{en,pt}.json`; ICU plurals.

| Key (suffix) | en | pt |
|---|---|---|
| `new.title` | New prediction | Nova predição |
| `new.runOn` | Run on | Executar em |
| `new.scopeTask` | A task | Uma tarefa |
| `new.scopeJob` | A job | Um job |
| `new.scopeItems` | Items I chose | Itens que eu escolhi |
| `new.chooseItems` | Choose items… ({count} chosen) | Escolher itens… ({count} escolhidos) |
| `new.itemLimit` | You can choose up to {max} items. | Você pode escolher até {max} itens. |
| `new.workflow` | Workflow | Workflow |
| `new.versionLatest` | Version {number} (latest) · saved {date} | Versão {number} (mais recente) · salva em {date} |
| `new.version` | Version {number} · saved {date} | Versão {number} · salva em {date} |
| `new.openEditor` | Open in editor | Abrir no editor |
| `new.priority` | Priority | Prioridade |
| `new.summary` | {count, plural, one {# image} other {# images}} · {queue} · results are kept per image, you can stop and continue. | {count, plural, one {# imagem} other {# imagens}} · {queue} · os resultados ficam guardados por imagem, você pode parar e continuar. |
| `new.predict` | Predict | Predizer |
| `new.noVersion` | Save a workflow version first. | Salve uma versão do workflow primeiro. |
| `new.noItems` | Import images or videos first. | Importe imagens ou vídeos primeiro. |
| `new.noOutput` | This version has no Output block, so there would be no report. Add one in the editor. | Esta versão não tem bloco Output, então não haveria relatório. Adicione um no editor. |
| `new.modelMissing` | A model of this workflow is no longer in Models. | Um modelo deste workflow não está mais em Modelos. |
| `new.queued` | Prediction queued: {count, plural, one {# image} other {# images}}. | Predição na fila: {count, plural, one {# imagem} other {# imagens}}. |
| `runs.title` | Runs | Execuções |
| `runs.empty` | No predictions yet. Choose what to run on and press Predict. | Nenhuma predição ainda. Escolha onde executar e clique em Predizer. |
| `runs.loadError` | Could not load the runs. | Não foi possível carregar as execuções. |
| `status.waiting` | Waiting in the {queue} (position {position}) | Aguardando na {queue} (posição {position}) |
| `status.running` | Running | Em execução |
| `status.stopping` | Stopping after the current image… | Parando depois da imagem atual… |
| `status.stopped` | Stopped · {done} of {total} kept | Parada · {done} de {total} guardadas |
| `status.interrupted` | Interrupted | Interrompida |
| `status.done` | Done | Concluída |
| `status.failed` | Failed | Falhou |
| `progress` | {done} of {total} done | {done} de {total} concluídas |
| `summary` | {done} done · {failed} failed · {regions, plural, one {# region} other {# regions}} | {done} concluídas · {failed} com falha · {regions, plural, one {# região} other {# regiões}} |
| `howItRan` | How it ran | Como foi executada |
| `cancel.title` | Stop this prediction? | Parar esta predição? |
| `cancel.body` | The {done} images already done are kept. You can continue later from image {next}. | As {done} imagens já concluídas ficam guardadas. Você pode continuar depois a partir da imagem {next}. |
| `cancel.confirm` | Stop prediction | Parar predição |
| `resume` | Resume | Continuar |
| `resumed` | Continuing: {count, plural, one {# image} other {# images}} left. | Continuando: {count, plural, one {falta # imagem} other {faltam # imagens}}. |
| `discard.body` | Discard keeps the {done} results already written, but the run will not continue. | Descartar mantém os {done} resultados já gravados, mas a execução não continua. |
| `stoppedBanner` | Stopped. {done} images are done and kept. | Parada. {done} imagens estão concluídas e guardadas. |
| `finishedBanner` | Finished: {count} images in {duration}. | Concluída: {count} imagens em {duration}. |
| `olderVersion` | This run used version {run}; the latest is {latest}. | Esta execução usou a versão {run}; a mais recente é a {latest}. |
| `filter.status` | Status | Situação |
| `filter.all` / `withRegions` / `nothing` / `failed` / `notRun` | All · With regions · Nothing found · Failed · Not run yet | Todas · Com regiões · Nada encontrado · Com falha · Ainda não executadas |
| `filter.class` | Class | Classe |
| `tile.name` | {name}, {count, plural, one {# region} other {# regions}} | {name}, {count, plural, one {# região} other {# regiões}} |
| `tile.frame` | frame {index} · {time} | quadro {index} · {time} |
| `viewer.position` | {index} of {total} | {index} de {total} |
| `viewer.boxes` / `masks` / `labels` / `opacity` | Boxes · Masks · Labels · Opacity | Caixas · Máscaras · Rótulos · Opacidade |
| `viewer.hideBelow` | Hide below score (display only) | Ocultar abaixo do score (só na tela) |
| `viewer.nothing` | Nothing found in this image. | Nada encontrado nesta imagem. |
| `viewer.failed` | This image failed: {message} | Esta imagem falhou: {message} |
| `viewer.notRun` | Not run yet. | Ainda não executada. |
| `viewer.missingFiles` | The results of this image are no longer on disk. | Os resultados desta imagem não estão mais no disco. |
| `regions.caption` | Regions in {name} | Regiões em {name} |
| `regions.colClass` / `colScore` / `colFoundBy` / `colLabels` / `colMask` | Class · Score · Found by · Labels · Mask | Classe · Score · Encontrada por · Rótulos · Máscara |
| `regions.tiles` | {block} (tiles, merged by {stitch}) | {block} (partes, unidas por {stitch}) |
| `regions.unknownBlock` | Unknown block | Bloco desconhecido |
| `regions.skipped` | {block} — skipped by {gate} | {block} — pulado por {gate} |
| `regions.hiddenByScore` | hidden by the score filter | oculta pelo filtro de score |
| `trace` | Item trace | Rastro do item |
| `copyDetails` | Copy details | Copiar detalhes |
| `export.menu` | Export | Exportar |
| `export.csv` | Results as CSV (whole run) | Resultados em CSV (execução inteira) |
| `export.jsonl` | Results as JSON Lines (whole run) | Resultados em JSON Lines (execução inteira) |
| `export.itemCsv` / `itemJson` / `itemOverlay` | This image: CSV · JSON · overlay PNG | Esta imagem: CSV · JSON · overlay PNG |
| `export.partial` | Includes the {count} images done so far. | Inclui as {count} imagens concluídas até agora. |
| `notFound` | This prediction does not exist. | Esta predição não existe. |
| activity name `workflow.run` | Predict · {scope} | Predizer · {scope} |

## 10. Backend changes

The page cannot ship on today's API: there is no route to start a run, no way to read results over HTTP
and no item image. All pieces are small and reuse `tasks/workflow_runs.py`, the worker files and the
activities API. Every list is cursor paged with `{items, next_cursor, total, total_is_estimate}`
(03-architecture §4).

1. **B1 Start a prediction (needed).** `POST /api/v1/projects/{pid}/predictions` body
   `{version_number, scope: {kind: "task" | "job" | "items", task_id?, job_id?, item_ids?}, priority?}`.
   The server resolves the scope to item ids **in position order** (the client never pages 10,000 ids) and
   calls `submit_workflow_run`; same limits and errors (`model_not_found`, validation of `item_ids`, project
   and version not found). Adds to the stored summary a `scope` `{kind, id, label}` so the runs list can
   name the run without reading `input.json`. If Q2 = refuse, it answers `predict_no_output` when the
   version has no `output` node. Answers 202 (accepted) with the queued activity.
2. **B2 List runs (needed).** `kind` filter on `GET /activities` (repeatable), or a thin
   `GET /projects/{pid}/predictions` over it; either way paged and sorted by `created_at`.
3. **B3 Read results (needed).** Under `/api/v1/predictions/{activity_id}`:
   - `GET /results?status=&class_id=&limit=&cursor=`: one entry per **input item in run order**, also while
     running: `{item_id, source_name, kind, frame_index, timestamp_seconds, status: done | failed | pending,
     seconds, region_count, class_counts, error_code}`. Built from `input.json` order and the result files
     (`pending` when no file yet). To avoid opening thousands of report files per page, the worker also
     appends one summary line per item to `results/index.jsonl` (it already has the counts when it writes
     the item); the server reads that file, last line per item wins (a resumed run rewrites it).
   - `GET /results/{item_id}`: the result document plus the report (regions, skipped) in one answer.
   - `GET /results/{item_id}/overlay.png`, `/report.csv`, `/report.json`: the files, `404
     result_not_found` when absent; paths built from the validated `item_id` only (never from the request
     path text).
   - `GET /summary`: counts per status and per class (from `index.jsonl`), for the summary line and filters.
   - Notes (as built): `GET /results/{item_id}` leaves out the raw `outputs` of the result document
     (they duplicate the report). The `status` filter values are `with_regions`, `nothing_found`, `failed`
     and `pending` (plus `done`). The results API returns class ids only; names and colours come from the
     project classes. There are no separate mask files: masks are RLE inside the report.
   - Robustness: the index is rewritten on resume with a bounded retry when Windows reports the file as
     held open, and readers retry the same way. `GET /summary` also returns `unreadable`: finished items
     whose result file (or report file, for an item with regions) is missing. The UI may show it as a
     quiet note; it is not an error state.
4. **B4 Whole-run export (needed).** `GET /predictions/{id}/export.csv` and `/export.jsonl`, streamed, in
   run order, items done so far; CSV columns = `item_id, source_name, frame_index, timestamp_seconds` + the
   report columns, same BOM and formula defusing as `report_export.py` (reuse `safe_cell` and
   `report_csv`, do not copy them).
   Notes (as built): an item whose file is missing or unreadable mid-run is left out and the export goes
   on; the count is the `unreadable` field of the summary and a warning in the server log (a streamed
   response cannot carry it in headers).
5. **B5 Item image (needed, shared with Data and #64).** `GET /api/v1/items/{item_id}/image` (the blob with
   its content type, `Cache-Control` immutable since blobs are content-addressed) and
   `?size=256` thumbnails (cached next to the blob). This also fills `itemImageUrl()` in the Items grid and
   the Test-on-a-sample picker; it may land under #64 or Data, whichever comes first.
6. **B6 Overlay colours (only if Q3 = yes).** Pass the class `color` in the worker's `classes` input and
   use it in `class_color` when set, so the PNG matches the screen.
7. **Not needed now**: a results table in the database (files stay the stored result; Q5), a folder
   source outside the project (Q1), video playback (frames are items).

## 11. Tokens

Only existing tokens (`styles/tokens.css`): layout `--inspector-w` (results grid width), `--space-2`/`--space-4`
rhythm, tiles `--radius-md`, `--border`, `--bg-surface-2` behind images, selected tile `--bg-selected` +
`--focus-ring` when focused; status `--success`/`--warning`/`--danger`/`--info` with their `-soft`
backgrounds for banners; progress bar `--accent` on `--bg-surface-2`; viewer background `--bg-canvas`;
popovers `--shadow-popover`, `--z-popover`; region tag text `--text-xs`, numbers with `--font-mono` or
tabular figures; motion `--dur-fast`, `--ease-out`; touch `--touch`. Class colours come from data (project
classes), not tokens; the halo uses `--black`/`--gray-0`. No new token.

## 12. Split into pull requests

Small, merged at once; review fixes go in the next PR.

| # | Content | Depends on |
|---|---|---|
| B1 backend | Start a prediction with a server-resolved scope; scope in the summary; Output check if Q2 | Q2 |
| B2 backend | `kind` filter on activities | — |
| B3 backend | Worker `index.jsonl`; results list, item result, item files, summary | — |
| B4 backend | Whole-run CSV and JSONL export | B3 |
| B5 backend | Item image and thumbnail endpoint (+ `itemImageUrl`) | — |
| F1 frontend | Runs page: form (task / job scope, version select, mini path, disabled reasons), runs list paged, start → detail | B1, B2 |
| F2 frontend | Item picker dialog (multi-select, paged) for "Items I chose" | F1, B5 |
| F3 frontend | Run detail: header, progress via SSE, cancel confirm, resume, discard, banners, results grid paged with filters and live tiles | B3, B5 |
| F4 frontend | Result viewer: image, SVG boxes and captions, mask canvas, toggles, zoom/pan, region table linked, cascade "Found by"/labels/skipped, item trace, Copy details | F3 |
| F5 frontend | Export menu; display-only score filter (if Q6); tablet strip; phone list and full-screen item | F4, B4 |

## 13. Reviewer checklist (designer + UX/UI)

- [ ] The common checklist of workflow-editor §11 (breakpoints 1440/1024/800/375, 320 px reflow, tokens
      only, light/dark/high contrast, en + pt, keyboard, screen reader, reduced motion, URL state).
- [ ] Start a run on a task with the mouse only and with the keyboard only; the detail opens; Activity shows
      "Predict · {task}".
- [ ] Results appear tile by tile while running, without the grid jumping or focus moving.
- [ ] Cancel asks, keeps done items; Resume continues and skips them; the run ends with every item done
      (issue #65 done-when).
- [ ] Interrupted run (stop the server mid-run): Resume and Discard behave as §5.3.
- [ ] A cascade workflow (Detect → Crop → Classify → Attach labels → Output): each row names the detector
      in Found by and the classifier label in Labels; the caption on the image matches the row.
- [ ] A gate that skips a branch shows "skipped by" and no error; an image with nothing found says so.
- [ ] A failed item shows its message and Copy details; the Failed filter lists it.
- [ ] Masks drawn where the overlay PNG draws them (compare on one image); boxes readable on a dark and a
      light image in both themes.
- [ ] Video frames show frame index and time; Prev/Next walks frames in order.
- [ ] Paging everywhere: runs, results grid, item picker, region table (> 100 regions).
- [ ] Whole-run CSV opens in a spreadsheet with accents intact and no formula executed.
- [ ] Phone: start, watch, cancel, resume and read one result.

## 14. Open questions for the project lead

- **Q1** Should Predict also run on a folder of the computer that was never imported (it would need a
  folder allow-list like model import, and the results would point to files outside the project), or
  should a folder always be imported first, as a task, and then predicted?
- **Q2** Should **Predict** refuse a workflow version that has no Output block, or run it anyway and show
  only block counts and the trace for each image?
- **Q3** The overlay PNG uses a fixed palette, while the screen would use the project class colours.
  Should the PNG be changed to use the project colours (backend B6), so the download looks like the screen?
- **Q4** Is a whole-run CSV and JSON Lines enough as the run export, or should there also be a ZIP of all
  overlay PNGs (large for big runs)?
- **Q5** How long should prediction results stay on disk, and should they move to a results table later
  (needed to search "all images with a truck" across runs)? Today they live only in the activity folder.
- **Q6** Should the result viewer offer a display-only "Hide below score" slider (it does not re-run the
  model and does not change the files), or would that confuse users about what was predicted?
- **Q7** Should the form let the user pick an older workflow version, or always run the latest saved one?
- **Q8** Should users choose the priority (normal or background) of a prediction, or should it always be
  normal?
- **Q9** For video tasks, is browsing frame by frame enough for #65, or is a timeline with counts per frame
  expected now (it is listed with the video work of a later phase)?
