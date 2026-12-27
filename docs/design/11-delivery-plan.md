# 11 — Delivery plan for the project pipeline (slices S1–S5)

Status: **proposal for review** (2026-12-26). Prepared with AI assistance after three rounds of panel review;
it replaces the M0–M10 milestones of [10-project-pipeline.md](10-project-pipeline.md) §11. The slice order
is binding (decision 22); the PR lists are working proposals, open to review, and each later slice is
planned again from its screen specs before it starts. Slice 1 codes against
[13-slice1-contracts.md](13-slice1-contracts.md). Part of #172, #173, #174 and #175.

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
| **S2 — CL foundation loop** | Set aside images to measure, label about 30 images blind and the rest with SAM and suggestions, learn (memory, matching), measure on the measure set with `n` and an interval, make a version current, pre-annotate, label more, learn again | Annotation tables (regions, labels, suggestions, provenance, revisions, CL `complete`/`absent` marks); the group map; measure set (draw, append, blind rule, Data panel, chips); Review images (manual Ignore / trash / delete for good with the impact preview, exact duplicates from import groups); Annotate (boxes, SAM click → mask or box, suggestions answered, random queue, labelling target; polygons and masks after boxes, still in S2 by decision 6); foundation Train (memory, matching) with training snapshots and the class map; weights consent as a `net` activity; model versions, first version current, Make current with the paired verdict; Evaluate v1; Predict pre-annotate mode with provenance; Select items; "Most useful first" pick action in Annotate; "Waiting for you" in Activity |
| **S3 — Curation depth** | Find blurry, broken and near-duplicate images, keep the best of each group in one action, export a clean dataset | Embeddings cache and extractor (consent); Quality (CL health + three activelabel metrics); Duplicates (DINOv2 groups, similar band, pHash, keep rank, bulk keep-best); findings table (latest per check, item, extractor); Review with checks linked and the restricted auto-ignore rule (decision 17); class balance view; export dataset action (COCO, YOLO); storage panel per project; minimap and level-of-detail nodes; Evaluate `by_group` |
| **S4 — Traditional models and comparison** | Split with groups (test part = measure set), train a torchvision model, compare it with the foundation model on the same images, export ONNX | Split (activelabel `datasets/`, test = measure set, group warning, inheritance of train/val); traditional Train (vendored activelabel workers, torchvision families first); licence gate (Ultralytics YOLO off and out of releases until the legal check of decision 20); Evaluate cross-type compare (`measure_set_mismatch`); export model action; annotation formats beyond COCO/YOLO if needed by then |
| **S5 — Depth, on request** | Power features | Listed in §5; each is planned when asked for |

## 3. Slice 1 in PR-sized steps

The contract every slice 1 PR codes against (tables, migration order, run ownership, hook, fingerprints,
Import and Predict scope, API, document and adapter shapes, routes, shared code) is
[13-slice1-contracts.md](13-slice1-contracts.md), written as **A1**. PRs that need a contract section name
it in **Needs**. Each PR: one concern, mirror tests with no duplicated test, en + pt strings, a change
fragment; backend files ≤ 1,500 lines and functions ≤ 150; frontend files ≤ 400 lines and functions ≤ 80,
new styles in new files (`canvas.css`, `stage.css`, `grid.css`, `table.css`, `status.css`), no hard-coded
strings, tokens only. Scope letters: S small, M medium; no PR below is L (the L items of the readiness
review are split).

### 3.1 Contract and design (A, D)

| PR | Content | Needs | Files touched | Test plan |
|---|---|---|---|---|
| A1 | Slice 1 contracts; contradictions of docs 10, 11, 12 and the screen specs fixed | — | `docs/design/**` | review by designer, UX/UI and backend/frontend reviewers before B3, B4a–B14, F5–F19 code |
| D1 | Copy tables of the screen specs against 12 (block not stage, removal ladder, version names, Parameters / Last run, state words) and a docs grep gate for "etapa", "estágio" and "stage" in copy cells | A1 | `docs/design/screens/*.md`, `tests/rules/` docs check | grep gate test |
| D2 | Check first-run, Project settings, canvas and Home specs with the designer and UX/UI | A1 | `docs/design/screens/{first-run,project-settings,project-canvas,home}.md` | checklist in each spec |
| D3 | Check the S2 specs (Evaluate, Select items, measure-set panel of Data, Annotate blind rule) so S2 frontend never waits | — | `docs/design/screens/stage-{evaluate,select-items,data,annotate}.md` | checklist |

### 3.2 Backend (B)

| PR | Content | Needs | Files touched | Test plan |
|---|---|---|---|---|
| B0 | Empty `common/`, `pipeline/`, `orchestration/`, `blocks/` packages; layers and pipeline rules (13 §9); `web/routers.py` router list | — | `src/.../{common,pipeline,orchestration,blocks}/__init__.py`, `tests/rules/test_layers.py`, `web/app.py`, `web/routers.py` | rule tests; app factory still mounts every router |
| B1 | `pipeline/` pure core: document (13 §8.1), port kinds `items`, `model`, `predictions`, validation codes `pipeline_cycle`, `port_kind_mismatch`, `port_single_link` with its own issue type; `hash_json` imported from `workflow/hashing.py` | B0, A1 §8.1 | `pipeline/{document,ports,validation,issues}.py`, `tests/fixtures/pipeline_document.json` | pure unit tests; golden fixture shared with the frontend |
| B2 | Block contract, explicit `blocks/_registry.py`, manifests and params of `import_data` and `predict` (no code moves); `GET /api/v1/blocks/pipeline` | B1, A1 §5, §7.1 | `pipeline/contract.py`, `blocks/_registry.py`, `blocks/{import_data,predict}/{manifest,params}.py`, `web/api/pipeline_blocks.py`, `web/routers.py` | registry test; catalogue fixture compared with the frontend fixture |
| B3 | Generic versioned-document service, mixin and router extracted from workflow versions (behaviour unchanged), then `pipeline_versions` (migration 0011), save / get / latest / list / validate, `pipeline_version_conflict`, `pipeline_invalid`, `pipeline_version_not_found` | B1, B2, A1 §2.3, §9 | `projects/versioned_documents.py`, `projects/workflow_versions.py`, `projects/pipeline_versions.py`, `projects/errors.py`, `core/errors.py`, `storage/versioned_tables.py`, `storage/workflow_tables.py`, `storage/pipeline_tables.py`, `storage/migrations_versions/versions/r0011_pipeline_versions.py`, `web/api/{versioned_documents,workflow_versions,pipeline_versions}.py` | existing workflow-version tests unchanged and green; migration up/down; equal hash reuses; 409 on stale base; invalid save 422; invalid draft validates |
| B4a | `pipeline_runs`, `block_runs`, `block_run_inputs`, `artifacts` (migration 0012 or 0013, whichever merges first takes 0012); run-state enum and transition table in `pipeline/` | B3 (migration order), A1 §2.4 | `pipeline/run_states.py`, `storage/run_tables.py`, `r00NN_block_runs.py` | transition truth table; migration up/down |
| B4b | `orchestration/run_files.py`: short ids, run folders, `input/input.json`, artifact rows, sizes, remove and purge helpers | B4a, A1 §3 | `orchestration/run_files.py` | `tmp_path` tests: create, size, remove, purge marker |
| B4c | Project columns `description`, `annotation_types`, `store_revision`, `deleted_at`; trash-aware name index (migration 0010); description in create / patch / list; `bump_store_revision` in import apply and class changes | A1 §2.5 | `storage/project_tables.py`, `r0010_project_columns.py`, `projects/{service,models}.py`, `tasks/import_apply.py`, `web/project_schemas.py`, `web/api/projects.py` | migration with data; name reuse after trash; revision bumps once per import and per class write |
| B5 | Orchestration, release model: `OrchestratingEventSink`, reconcile at start, submit only when every upstream run is done, release downstream, failure isolation, orphan rule; `data.import` and `workflow.run` kinds reused; **no change to `activities/`** | B4a, B4b, B2, A1 §4 | `orchestration/{event_sink,orchestrator,reconcile}.py`, `web/app.py`, `web/runtime.py` | fake runner: fan-in of two upstreams, failure stops only downstream, cancel of waiting runs, restart replay, orphan relink |
| B6a | Import block service over today's preview and apply: new task named after the folder, sampling by time, output `task_ids` | B5, A1 §5.1 | `blocks/import_data/service.py`, `tasks/importing.py` (params only) | existing import tests wrapped; output mapping; params validation |
| B6b | Import into an existing task: new jobs at its end, positions and job lengths | B6a | `tasks/{service,splitting,import_apply}.py`, `blocks/import_data/service.py` | apply into a task with jobs; job lengths kept; refusal while another run writes the task |
| B7 | Predict block service: project model, implicit graph per task, graph reference pinned at run time, class mapping, `predict_no_model`, `predict_no_class_match`, `predict_too_many_items` | B5, B13, A1 §5.2 | `blocks/predict/{service,implicit_graph}.py`, `tasks/workflow_runs.py` (reuse only) | implicit graph for detection, classification, semantic segmentation; zero-shot refused without a graph; each refusal |
| B8a | Staleness v1 (13 §5.3), `GET …/pipeline/state`, run history and block-run list endpoints | B5, B4c, A1 §5.3, §7.1 | `pipeline/staleness.py`, `orchestration/state.py`, `web/api/pipeline_state.py`, `web/routers.py` | staleness truth table (each reason); Import excludes `store_revision`; state payload shape |
| B8b | Run, dry-run plan, cancel; refusals `input_not_ready`, `block_run_active`, `pipeline_run_active`, `pipeline_invalid`; SSE `block_run.updated`, `pipeline_run.updated`, `pipeline.saved` with coalescing | B8a, A1 §7.1, §7.3 | `orchestration/planning.py`, `web/api/pipeline_runs.py`, `web/broker.py` (coalescing key) | plan contents per scope; refusals; event payloads; coalescing window |
| B9 | Run files: sizes, clear temporary files, delete output files (Predict), delete input files, dependents, project storage totals | B4b, B8a, A1 §3 | `orchestration/run_files.py`, `web/api/block_run_files.py` | dependents; refusal while running; `output_removed` makes consumers stale |
| B10 | Project trash: delete impact, Move to trash (refused with `activity_running`), list, restore with `suggestion`, delete for good, empty; crash-safe purge | B4c, B4b, A1 §3, §7.1 | `projects/trash.py`, `web/api/trash.py`, `web/api/projects.py` | purge order with an interrupted purge; restore name clash; refusal while running |
| B11 | Lazy conversion with adopted runs (13 §6), `POST …/pipeline/convert`, model links | B3, B4a, B7, B13 | `orchestration/conversion.py`, `web/api/pipeline_versions.py` | idempotent; projects with 0, 1, many tasks; with and without item graphs and past prediction runs |
| B12 | Action rows API `POST /api/v1/projects/{pid}/actions/{name}`; first user: export of prediction results (existing endpoints stay, the action records the use) | B4a, A1 §7.1 | `orchestration/actions.py`, `web/api/actions.py` | action row shape; listing with block runs |
| B13 | `project_models` (migration 0012 or 0013, whichever merges first takes 0012), list, link, Remove from project with `model_in_use`, link on import | B4c (migration order), A1 §2.6 | `storage/model_tables.py`, `r00NN_project_models.py`, `models/project_links.py`, `web/api/{models,project_models}.py` | migration; refusal lists blocks of the latest canvas; workspace row kept |
| B14 | Project list summary and search: `q`, `state`, `sort`, counts, labeled share, pipeline state word, cached bytes, keyset paging | B4c, B8a | `projects/listing.py`, `web/api/projects.py`, `web/project_schemas.py` | filters and sort keys; paging stable under inserts |

### 3.3 Frontend (F)

| PR | Content | Needs | Files touched | Test plan |
|---|---|---|---|---|
| F1 | `common/`: `git mv components/ common/ui/`; move `CursorPager`, `FormField`, `ScrollRegion`, `formatters`, `dataParams`, `ActivityStatusBadge`, `Paged`, `retryUnlessRefused`; ESLint layer rule + `layers.test.ts`. **Merges alone, first** | — | `frontend/src/components/**`, `frontend/src/data/*`, every importer, `frontend/eslint.config.*`, `frontend/tests/rules/layers.test.ts` | moved tests green; layer test |
| F2 | Density and state tokens of 12 §3 on `common/ui/` controls | F1 | `styles/tokens.css`, `common/ui/*.css` | token snapshot; contrast test per state chip |
| F3 | `graph/` pure layer: `editHistory`, `placement`, `viewport`, `tidyLayout`, types and `GraphAdapter` (13 §8.2); the workflow editor uses a `workflowAdapter` | F1, A1 §8.2 | `graph/*.ts`, `workflow/graphModel.ts`, `workflow/*` imports | moved tests; adapter contract test with the golden pipeline fixture |
| F4a | `graph/` React canvas: `GraphCanvas`, `NodePort`, node shell with body slot, `ZoomControls`, `QuickAdd`, `ConnectDialog`, `GraphListView` | F3 | `graph/react/*`, `workflow/*` | moved component tests |
| F4b | State hooks: `useGraphEditor` split in two; `useVersionedDraft`, `useSaveVersion` behind `VersionsAdapter` | F4a | `graph/state/*`, `workflow/*` | one hook test suite for both adapters |
| F4c | Inspector to `graph/inspector/` | F4a | `graph/inspector/*`, `workflow/inspector/*` | moved tests |
| F5 | `pipeline/` module: api, query keys, catalogue / state / versions queries, `blockStates.ts`, `common/status/StatusChip.tsx` | F1, A1 §7.1 (mock first) | `pipeline/*`, `common/status/*` | state map covers every 12 §1.6 state; api mocks from the contract |
| F6 | One `EventSource` bus with `projectId`, `blockId`, `blockRunId`, `pipelineRunId`; `usePipelineEvents` (2 s coalescer, resync); `activity/` and `predict/useRunDetail.ts` use the bus | F5, A1 §7.3 | `common/live/*`, `activity/activityEventBus.ts`, `activity/useActivityEvents.ts`, `predict/useRunDetail.ts`, `pipeline/usePipelineEvents.ts` | one tick re-renders one node; resync after a gap |
| F7 | `blocks/_registry.ts` and `BlockUi` (`tabs`, `defaultView`, `Results`, `Parameters`, `runsColumns`), schema-only fallback block | F5 | `blocks/_registry.ts`, `blocks/fallback/*` | registry lazy-loads; fallback renders a schema form |
| F8a | Canvas read-only: route `/p/:pid/canvas` and redirect, palette by category (registered blocks), node anatomy with state, list view, empty canvas | F4a, F5, F7, B2, B8a | `canvas/*`, `app/routes*` | route and redirect table; list view parity with nodes |
| F8b | Canvas editing: add, connect, delete with Undo, one Next chip + More, validation strip | F8a, F4b, B3 (validate) | `canvas/*` | edit flows; invalid draft shows issues |
| F8c | Save, history menu (canvas v12), conflict 409, `v=` read-only view | F8b, B3 | `canvas/save/*` | conflict path; equal hash keeps the number |
| F9 | First-run cards (screens/first-run.md): card adds the block, saves canvas v1 silently, opens its block screen | F8c, F12, B13 (card 3) | `canvas/firstRun/*` | each card; card 3 hidden without a model |
| F10a | Run controls: `useRunActions`, `RunMenu`, refusals (`pipeline_invalid`, `input_not_ready`, `block_run_active`), auto-save of a valid draft on Run and Open | F8c, B8b | `pipeline/useRunActions.ts`, `pipeline/RunMenu.tsx` | auto-save then run; each refusal message |
| F10b | Plan preview dialog (Skipped / Pulado), stop dialog | F10a | `pipeline/PlanPreviewDialog.tsx`, `common/dialogs/StopDialog.tsx` | untick skips downstream; stop keeps what it says |
| F11 | Last run panel: compact `RunsTable`, `ImpactDialog`, file deletions, Clear temporary files, project totals | F10a, B9 | `pipeline/{RunsTable,useBlockRuns}.tsx`, `common/dialogs/ImpactDialog.tsx` | sizes; dependents listed; refusal while running |
| F12 | `stage/BlockFrame` and `/p/:pid/blocks/:bid/*` routes with `RedirectToBlock`, back link with `node=` | F10a, F11 | `stage/*`, `app/routes*` | redirect table test (12 §5) |
| F13a | Import block screen: `import` tab (form = parameters, preview, video plan line), `tasks` and `images` tabs for this block's tasks; `data/` import pieces move into `blocks/import_data/`; `/data/import` redirect | F12, B6a | `blocks/import_data/*`, `data/*` | form ↔ draft; Import runs the block; redirect |
| F13b | Project-wide Data page `/p/:pid/data/{tasks,images}` with today's task detail kept | F12 | `data/*`, `app/routes*` | routes; task detail unchanged |
| F14a | Predict Results tab and run detail moved into `blocks/predict/`; `/deploy/predict*` redirects | F12, B7 | `blocks/predict/results/*`, `predict/*` | moved tests; redirects |
| F14b | Predict Parameters: model picker (project models, "Add a model from this workspace", "Import a model"), What runs, "Edit as graph"; replaces `NewPredictionForm` | F14a, B13 | `blocks/predict/parameters/*` | implicit default; each refusal; picker links a model |
| F15 | Prediction steps tab: the editor on `graph/`, #142 starters only in its empty state; `workflow/` leftovers renamed `inference-graph/`; `/workflow*` redirects | F4c, F12 | `blocks/predict/graph/*`, `inference-graph/*` | moved editor tests; redirects |
| F16 | New project on one page (name, description) without the template step; retire `TemplateStep`, `templates.ts`, the editor template dialog; open the empty canvas | B4c | `projects/new/*`, `workflow/templates*` | create flow; description saved server-side |
| F17a | Home list per spec: table, search, pipeline word, Move to trash on `ImpactDialog` | F16, B14, B10 | `projects/list/*` | search, sort, state word; trash dialog |
| F17b | Trash page: restore with the name suggestion, delete for good, empty | F17a, B10 | `projects/trash/*` | restore clash; empty confirms size |
| F18 | Project settings page: general (name, description), classes (add, rename, colour, reorder, archive), models (Remove from project), storage, danger zone | F1, B4c, B13 | `projects/settings/*` | each section; `model_in_use` message; anchors |
| F19 | Sidebar Canvas / Data / Activity / Project settings; delete project-scope placeholders and stale tests; keep app-scope `/settings/*` pages | F12–F18 | `navigation/*`, `layout/*`, `pages/*` | navigation test; app pages still reachable |
| E2E | Playwright smoke: create, import (tiny fixture folder), predict (tiny deterministic ONNX in `frontend/tests/fixtures/`) | all of the above | `frontend/e2e/*` | the smoke itself |

Parallel shared-widget track (does not block S1; must finish before S2 frontend): `ThumbnailGrid`
migrating `ItemsGrid` and `ResultsGrid` in one PR; `DataTable` migrating Tasks/Jobs and Predict runs;
selection model + `BulkBar` + `useUndoToast` (first user: Data Images).

### 3.4 Order and parallel groups (by file contention)

Serial backbone: A1 → B0 → B1 → B2 → B3 → B4a → B4b → B5 → B8a → B8b. PRs in different groups below touch
different files, except the one-line additions to `web/routers.py` and the migration numbering (§2.1 of
doc 13), which the later PR rebases.

| Group | PRs | Shared files | Rule |
|---|---|---|---|
| G1 docs | A1, D1, D2, D3 | `docs/design/**` | A1 first; D1–D3 then in parallel (disjoint files) |
| G2 backend core | B0, B1, B2, B3, B4a, B4b, B5, B8a, B8b | `tests/rules/test_layers.py`, `web/app.py`, `storage/migrations_versions`, `projects/errors.py`, `core/errors.py` | merge in order |
| G3 backend data | B4c, B13, B14, B10 | `projects/`, `storage/project_tables.py` | B4c → B13 and B14 in parallel → B10; parallel with G2 except migration numbers |
| G4 block services | B6a → B6b, B7, B9, B11, B12 | `blocks/<id>/`, `tasks/`, `orchestration/` | after B5; B6a, B7, B9, B12 in parallel; B11 after B7 and B13 |
| G5 frontend foundation | F1 alone, then F2 ∥ F3, then F4a → F4b ∥ F4c | `common/`, `styles/`, `graph/`, `workflow/` | freeze `workflow/` during F3–F4 |
| G6 frontend modules | F5 → F6 ∥ F7 | new `pipeline/`, `blocks/`, `common/live/`, `activity/` bus | parallel with F3–F4 after F1 |
| G7 independent screens | F16 → F17a → F17b; F18 | `projects/` | F18 in parallel with the F16 chain |
| G8 canvas and block screens | F8a → F8b → F8c → F10a → F10b ∥ F11 → F12 → F9, F13a, F13b, F14a → F14b, F15 in parallel → F19 → E2E | `canvas/`, `pipeline/`, `stage/`, `blocks/<id>/`, `app/routes*` | block-screen PRs use separate folders |

Day one: A1 (this document set), D3, B0, F1. Then B1, B2, F2, F3, F5, F7 in parallel; B4c and B13 next to
B3 once A1 is merged.

## 4. Slice 2 by goal (planned in detail from its specs before it starts)

- Store: `regions`, `labels`, `suggestions` (provenance, revisions, marks), `item_states` (ignored, trashed),
  removal listeners and the impact endpoint; membership and content fingerprints; `label_snapshots`.
- `dataset_versions` (kinds `measure_set`, `train_snapshot`, `export` for Select items' Freeze; `split`
  arrives in S4) and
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
