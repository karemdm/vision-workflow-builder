# 11 — Delivery plan for the project pipeline (slices S1–S5)

Status: **proposal for review** (2026-12-26). Prepared with AI assistance after three rounds of panel review;
it replaces the M0–M10 milestones of [10-project-pipeline.md](10-project-pipeline.md) §11. The slice order
is binding (decision 22); the PR lists are working proposals, open to review, and each later slice is
planned again from its screen specs before it starts. Part of #172, #173, #174 and #175.

## 1. Principles

- **Vertical slices.** Each slice ends with something a person can use. Orchestration is built *with* the
  first blocks, never as a standalone milestone.
- **Lazy moves.** New code goes into new folders (`pipeline/`, `orchestration/`, `blocks/`); an existing
  module moves only in the PR that needs it moved, with its tests. No freeze window, no big-bang rename. The
  one up-front move is the frontend `graph/` layer, which the canvas needs in slice 1.
- **Parallel tracks.** Design (D), backend (B) and frontend (F) lines run in parallel. Backend PRs never
  wait for a screen check; a frontend PR waits only for its own screen's spec.
- **Small PRs.** One concern each, with tests (mirror rule, no duplicated tests), en + pt strings, a change
  fragment. Shared pieces are tested once in `common/` or `pipeline/`.
- **Reuse classes** (panel review, round 1): *worker kernels* (pure algorithms: health metrics, ranking, splitter,
  measure, compare, trainer workers) are vendored near-verbatim with their **upstream tests ported as the
  contract**, and frozen (no upstream tracking); *stores and services* are rewritten against SQLite, copying
  rules and tests as fixtures; *UI* is rewritten in React with the upstream behaviour as the spec.

## 2. Slices

| Slice | What a person can do at the end | Contents |
|---|---|---|
| **S1 — Map and plumbing** (no new ML) | Create a project from Home, import images, run a model they already have, all from the canvas; see block states and why a block needs a run; clear, delete and trash | `pipeline/` pure core; Import and Predict blocks wrapping today's code; orchestration (release model); block runs, action rows, run folders; staleness v1; run controls with the plan preview; Home; canvas with first-run cards; the Data and Predict block screens re-hosted from today's pages; Project settings (classes, imported models); results panel with sizes and the removal verbs; project trash; lazy conversion of existing projects; template step retired |
| **S2 — CL foundation loop** | Set aside images to measure, label about 30 images blind and the rest with SAM and suggestions, learn (memory, matching), measure on the measure set with `n` and an interval, make a version current, pre-annotate, label more, learn again | Annotation tables (regions, labels, suggestions, provenance, revisions, CL `complete`/`absent` marks); the group map; measure set (draw, append, blind rule, Data panel, chips); Review images (manual Ignore / trash / delete for good with the impact preview, exact duplicates from import groups); Annotate (boxes, SAM click → mask or box, suggestions answered, random queue, labelling target; polygons and masks as S2b, still in S2 by decision 6); foundation Train (memory, matching) with training snapshots and the class map; weights consent as a `net` activity; model versions, first version current, Make current with the paired verdict; Evaluate v1; Predict pre-annotate mode with provenance; Select items; "Most useful first" pick action in Annotate; "Waiting for you" in Activity |
| **S3 — Curation depth** | Find blurry, broken and near-duplicate images, keep the best of each group in one action, export a clean dataset | Embeddings cache and extractor (consent); Quality (CL health + three activelabel metrics); Duplicates (DINOv2 groups, similar band, pHash, keep rank, bulk keep-best); findings table (latest per check, item, extractor); Review with checks linked and the restricted auto-ignore rule (decision 17); class balance view; export dataset action (COCO, YOLO); storage panel per project; minimap and level-of-detail nodes; Evaluate `by_group` |
| **S4 — Traditional models and comparison** | Split with groups (test part = measure set), train a torchvision model, compare it with the foundation model on the same images, export ONNX | Split (activelabel `datasets/`, test = measure set, group warning, inheritance of train/val); traditional Train (vendored activelabel workers, torchvision families first); licence gate (Ultralytics YOLO off and out of releases until the legal check of decision 20); Evaluate cross-type compare (`measure_set_mismatch`); export model action; annotation formats beyond COCO/YOLO if needed by then |
| **S5 — Depth, on request** | Power features | Listed in §5; each is planned when asked for |

## 3. Slice 1 in PR-sized steps

Order inside a line is dependency order. B1–B5 are the only serial chain; F1 and D1–D3 start on day one.

### 3.1 Design (D)

| PR | Content |
|---|---|
| D1 | Apply [12-ui-conventions.md](12-ui-conventions.md) to the copy tables of the eight screen specs (block not stage, removal ladder, version names, Parameters / Last run) |
| D2 | Check [screens/first-run.md](screens/first-run.md), [screens/project-settings.md](screens/project-settings.md) and the canvas/Home changes of 2026-12-26 with the designer and UX/UI |
| D3 | Check the S2 specs ([screens/stage-evaluate.md](screens/stage-evaluate.md), [screens/stage-select-items.md](screens/stage-select-items.md), measure-set panel in [screens/stage-data.md](screens/stage-data.md), Annotate blind rule) so S2 frontend never waits |

### 3.2 Backend (B)

| PR | Content | Tests |
|---|---|---|
| B1 | `pipeline/` pure package: document (blocks, links, params, ui), port kinds `items`, `model`, `predictions`, validation codes `pipeline_cycle`, `port_kind_mismatch`, `port_single_link`; canonical hashing **imported** from `workflow/hashing.py` | pure unit tests; document shape equal to the workflow document (frontend `graph/` reuse) |
| B2 | Block contract, `blocks/_registry.py`, manifests and params of `import_data` and `predict` only (no code moves); `GET /blocks/pipeline` | registry discovers folders; catalogue fixture shared with the frontend |
| B3 | `pipelines` + `pipeline_versions` (Alembic r0008, mirroring `workflow_versions`); save, get, list, validate; invalid save refused, draft may be invalid; 409 on conflict | migration up/down; save/validate API |
| B4 | `pipeline_runs`, `block_runs` (state enum from `pipeline/`, `kind` = `block` \| `action`, nullable `block_id` for project actions), `block_run_inputs` (upstream run ids, fingerprints); run folders `projects/<pid>/runs/<bid>/<rid>/{input,output,tmp}` with short ids in `common/artifacts/` | state machine table test; folder layout |
| B5 | Orchestration, release model: a block run's activity is submitted only when every upstream block run is done; on activity end record the run, release ready downstream; failures stop only their downstream; restart recovery from `block_runs`. **No change to `activities/`** | fan-in of two upstreams; failure isolation; restart replay |
| B6 | Import block service wrapping today's preview/apply activity; target task new (default) or existing; video plan (frames per clip, total) returned by preview. Modules stay in `tasks/` | wraps existing tests; plan numbers |
| B7 | Predict block service wrapping `workers/run_workflow.py`: model source = linked Train block (later) or a project model picked in Parameters; implicit Input → Detect/Classify → Output graph from the model's task, or a referenced item graph | implicit graph per task; refuses `predict_no_model` |
| B8 | Staleness v1: fingerprint = hash(type@version, params hash, upstream run ids, project `store_revision`); stale reason text; endpoints Run block, Run from here, Run pipeline (returns the plan first, then starts), Cancel; SSE `block_run.updated` coalesced | plan contents; refusal codes `input_not_ready`, `block_run_active`, `pipeline_invalid` |
| B9 | Run files: per-run sizes, Clear temporary files, Delete output files (lists dependents, refuses a current model), Delete input files (Advanced) | dependents; refusal while running |
| B10 | Project trash: Move to trash (cancels running activities first), restore, empty = purge of run folders, rows and unshared blobs (CL `project_trash`, `purge`) | crash-safe purge order |
| B11 | Lazy conversion: a project without a pipeline gets Import(existing tasks) → Predict(current workflow version) the first time its canvas is opened. Table `workflow_versions` keeps its name | conversion idempotent |
| B12 | Action rows API (`POST /p/:pid/actions/<name>`, listed with block runs); first users are export of prediction results and, in S2, the measure set | action row shape |

### 3.3 Frontend (F)

Every PR: files ≤ 400 lines, functions ≤ 80; new styles in new files (`canvas.css`, `stage.css`,
`grid.css`, `table.css`, `status.css`); no hard-coded strings; tokens only.

| PR | Content | Needs |
|---|---|---|
| F1 | `common/`: `git mv components/ common/ui/`, move `CursorPager`, `FormField`, `ScrollRegion`, `formatters`, `dataParams`, `ActivityStatusBadge`, `Paged`, `retryUnlessRefused`; ESLint layer rule + `layers.test.ts` | — |
| F2 | Density and state tokens of 12 §3, applied to `common/ui/` controls only | — |
| F3 | `graph/` pure layer: `editHistory`, `placement`, `viewport`, `tidyLayout`, `GraphNode/GraphEdge/GraphPort` generics and one `GraphAdapter` (`kindsConnect`, `ports`, `many` links, `dashedLink`, node body slot); the workflow editor consumes it | — |
| F4 | `graph/` React layer and state: canvas, `NodePort`, node shell, `ZoomControls`, `QuickAdd`, `ConnectDialog`, `GraphListView`, `useGraphEditor` split in two, `useVersionedDraft` / `useSaveVersion` behind a versions adapter, inspector to `graph/inspector/` | F3 |
| F5 | `pipeline/` module: api, keys, catalogue/state/versions queries, `blockStates.ts`, `common/status/StatusChip.tsx` | B2 contract (mock first) |
| F6 | Bus generalisation + `usePipelineEvents` (2 s coalescer, resync, per-node select) | F5 |
| F7 | `blocks/_registry.ts` and the `BlockUi` contract, with a schema-only fallback block | F5 |
| F8 | Canvas read-only + edit: palette by category (registered blocks only), node anatomy, list view, add/connect/delete with Undo, one suggested Next chip + More, validation strip, Save with history menu, conflict 409, `/p/:pid` → `/p/:pid/canvas` | F4, F7 |
| F9 | First-run cards ([screens/first-run.md](screens/first-run.md)): card adds the block, saves canvas v1 silently, opens its block screen | F8 |
| F10 | Run controls: `useRunActions`, `RunMenu`, plan preview dialog, gate dialog, stop dialog; auto-save of a valid draft on Run and Open ("Saved as canvas v13") | F8, B8 |
| F11 | Last run panel: compact `RunsTable`, `ImpactDialog`, file deletions, Clear temporary files, project totals | F10, B9 |
| F12 | `stage/BlockFrame` and `/p/:pid/blocks/:bid/*` routes with `RedirectToBlock` | F10, F11 |
| F13 | Import block UI: `data/` moves into `blocks/import_data/`; tabs Tasks, Images, Import; `/p/:pid/data`; video plan line; redirects | F12 |
| F14 | Predict block UI: `predict/` moves into `blocks/predict/`; Results tab; Parameters replaces `NewPredictionForm`, model source picker (model-picker.md); redirects | F12 |
| F15 | Graph tab inside Predict ("Prediction steps"): the editor on `graph/`, the #142 starters only in its empty state; `workflow/` leftovers renamed `inference-graph/` | F4, F12 |
| F16 | New project on one page without the template step; retire `TemplateStep`, `templates.ts` and the editor template dialog; open the empty canvas | — |
| F17 | Home list per spec (table, search, pipeline word from the block state map, Move to trash on `ImpactDialog`) and Trash | B10 |
| F18 | Project settings page (name, description, annotation types, classes, imported models, danger zone) | B3 |
| F19 | Navigation: sidebar Canvas / Data / Activity / Project settings; delete `PlaceholderPage`, `pages.ts`, `pageTabs.ts` and stale tests | F12–F18 |

Parallel shared-widget track (does not block S1; must finish before S2 frontend): `ThumbnailGrid`
migrating `ItemsGrid` and `ResultsGrid` in one PR; `DataTable` migrating Tasks/Jobs and Predict runs;
selection model + `BulkBar` + `useUndoToast` (first user: Data Images).

One Playwright smoke test (create, import, predict) closes S1.

## 4. Slice 2 by goal (planned in detail from its specs before it starts)

- Store: `regions`, `labels`, `suggestions` (provenance, revisions, marks), `item_states` (ignored, trashed),
  removal listeners and the impact endpoint; membership and content fingerprints; `label_snapshots`.
- `dataset_versions` (kinds `measure_set`, `train_snapshot`; `split` and `export` arrive in S3–S4) and
  `dataset_members`; the group map (video, SHA, dhash) recorded as `group_basis`.
- Measure set: draw, append, blind rule; Data panel, chips, action rows.
- Annotate backend (409 on conflict), resident SAM service with CPU fallback, click → mask or box.
- Foundation Train memory + matching (CL kernels vendored with tests), devices, weights consent; snapshot
  at queue time; model versions; first version current; paired verdict.
- Evaluate v1 (n, group count, 95 % group-bootstrap interval, floors, paired verdict, per class, per task).
- Predict pre-annotate (one code path: the item graph writes suggestions, skipping the measure set).
- Select items; Review images (manual); "Most useful first" pick (CL ranking, random share kept).
- Frontend: Data measure panel, Review grid (tiles + grid + bar), Annotate Jobs + annotator (boxes,
  suggestions, SAM; polygons and brush next), Train brief start + Versions, Evaluate, Select items.

## 5. Deferred (not in S1–S4)

- **Blocks:** Outliers (HDBSCAN dependency), Label check (the model-fed check waits for K-fold; CL's
  out-of-fold classification check may come earlier), active-learning select as a block with rounds and
  the stop signal.
- **Evaluate:** coverage and Likely calibration beyond the memory family, cross-fit, evaluating a whole
  item graph's predictions, drift histograms.
- **Training:** finetune and LoRA with resume, K-fold, grid/random/replicas beyond Single, auto-learn, warm
  start, tiled training, Ultralytics YOLO enabled by default (waits for the legal check).
- **Prediction:** open-vocabulary pre-annotation, TTA/tiles/WBF as item-graph starters, run on chosen items.
- **Formats and integrations:** CVAT XML / MOT / video formats, CVAT sync, project package import/export,
  creating a project from a dataset.
- **Data model:** tags and metadata fields, class merge/split flows (the class map is stored from S2),
  dataset diff, video tracking and interpolation, oriented boxes.
- **Team (decision 26):** named annotators, assignees, roles, QA sampling, agreement metrics.
- **UX:** Curate macro in the palette, desktop notifications, time estimates in the plan preview, phone
  read-only canvas, keyboard remapping, labelled frames on the canvas, similarity map, damaged-folder
  section on Home, Home tiles view.
- **Infrastructure:** per-item Merkle fingerprints until measured, `project_data/` split by aggregate at
  the second aggregate, reconcile/orphan scan, a 100k-image load test (before S3), more e2e tests.

**Never** (contradicts a decision or adds a parallel mechanism): loops on the canvas, hidden copies of
deleted labels, a second pre-annotation code path, renaming the `workflow_versions` table, a pre-filled
canvas (decision 24).
