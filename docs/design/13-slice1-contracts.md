# 13 — Slice 1 contracts (A1)

Status: **working decisions, open to review** (2026-12-26). Prepared with AI assistance from the round-4
readiness review; each decision below resolves one of its fourteen blocking ambiguities and was checked
against the code on `main`. Only the decisions in [10-project-pipeline.md](10-project-pipeline.md) §0 are
binding; where this file and doc 10 disagree on slice 1, this file wins until doc 10 is corrected in the
same PR that notices it. Words, states, routes and component names stay in
[12-ui-conventions.md](12-ui-conventions.md); slices and PR ids stay in
[11-delivery-plan.md](11-delivery-plan.md) §3. Part of #172, #173, #174 and #175.

What slice 1 delivers is unchanged: Home, an empty canvas with first-run cards, an Import and a Predict
block wrapping today's code, the release model, staleness v1, run controls with the plan preview, run
files, project trash and lazy conversion (11 §2).

## 1. Facts from the code that shape the contract

| Fact (on `main`) | Consequence |
|---|---|
| Last migration is `r0008_zero_shot_models.py`, revision id `"0008"` | Slice 1 migrations start at **0009** (doc 10 said "from r0008") |
| `models` has no `project_id` and a unique `version` | Models are workspace-wide; projects need a link table (§2.6) |
| No prediction tables: a prediction run is a `workflow.run` activity; results live in `<workspace>/activities/<id>/results/` | A Predict run's output is the activity's results folder (§3) |
| Import stages files in the activity folder and deletes them after apply; the output is task, job and item rows plus shared blobs | An Import run has no output files (§3) |
| `ActivityRunner` finalisers run only on `done`, one per kind; `data.import` and `workflow.run` already use theirs | The terminal-state hook is a decorated event sink (§4) |
| `Activity.after` holds one id | The release model stays in orchestration (10 §5.4); `activities/` is unchanged |
| `tests/rules/test_layers.py` fails on an undeclared top-level package; `test_duplicates.py` fails on two identical bodies of ≥ 4 statements | B0 declares the new layers; B3 extracts a generic versioned-document service instead of copying `workflow_versions.py` (§9) |
| `submit_import` makes a new task named after the folder (`name` defaults to the folder or file name), `target_fps = 1.0` | Import S1 keeps both (§5) |
| `MAX_ITEMS_PER_RUN = 10,000` in `tasks/workflow_runs.py` | Predict S1 keeps the cap (§5) |
| Workflow document: `nodes[{id, block: "type@v", params, class_set, ui}]`, `edges[{id, source{node,port}, target{node,port}}]`, `schema_version` | The pipeline document uses the same shape (§8) |
| `uq_projects_active_name` is unique on `name` where `archived_at IS NULL` | The trash changes the predicate (§2.5) |

## 2. Tables, columns and migration order

### 2.1 Migration order

Revision ids are four-digit strings, file names `r00NN_<topic>.py`, `down_revision` the previous one. The
numbers below are the **expected** order, not a reservation: a PR takes the next free number when it
merges, and a PR that loses the race renumbers its file and `down_revision` before merging (two PRs that
add migrations never merge in parallel).

| Rev | PR | Content |
|---|---|---|
| 0010 | B4c | project columns and the trash-aware name index (merged; `down_revision` 0008, so 0009 is unused) |
| 0011 | B3 | `pipeline_versions` |
| 0012 | B13 | `project_models` (merged first) |
| 0013 | B4a | `pipeline_runs`, `block_runs`, `block_run_inputs`, `artifacts` (`down_revision` 0012) |
| 0016 | issue 355 | `project_states` (cached pipeline word, running blocks, trash bytes; backfilled), `tasks.blob_bytes`, and indexes on `activity_records`, `events` and `projects.deleted_at` |

Every migration has an up and down test with data (the pattern of the existing migration tests).

### 2.2 No `pipelines` table

Decision (2026-12-26): **no `pipelines` table.** One canvas per project (decision 18) makes the project row
the pipeline's identity; slice 1 has no per-pipeline field that a project column cannot hold. The canvas
history is `pipeline_versions` keyed by `project_id`. The ER diagram of 10 §2.7 reads `PROJECT ||--o{
PIPELINE_VERSION`. Revisit only if a project ever holds several canvases.

### 2.3 `pipeline_versions` (0011, B3)

Same columns as `workflow_versions`, through one shared mixin (§9): `id`, `project_id` (FK cascade),
`number` (1, 2, … per project), `document` (JSON), `content_hash` (SHA-256 of the canonical document, `ui`
included, as today), `note` (≤ `MAX_NOTE_LENGTH`), `created_at`. Unique `(project_id, number)`. Saving a
document whose hash equals the latest returns the latest (no new number), as `workflow_versions` does.

`workflow_versions` keeps its name (doc 11 "Never"); "item graph" is a UI and domain word only.

### 2.4 Run tables (0013, B4a)

`pipeline_runs`

| Column | Type | Notes |
|---|---|---|
| `id` | str(64) | short id (§3) |
| `project_id` | FK projects, cascade | |
| `version_number` | int | canvas version the run planned from |
| `scope` | `block` \| `from` \| `all` \| `selected` | |
| `root_block_id` | str null | for `block` and `from` |
| `plan` | JSON | ordered block ids with `will_run` and reason codes; unticked ids as `skipped` |
| `state` | `running` \| `done` \| `partly_failed` \| `failed` \| `cancelled` | |
| `created_at`, `finished_at` | datetime | |

`block_runs` (block runs and action rows, 10 §2.12)

| Column | Type | Notes |
|---|---|---|
| `id` | str(64) | short id |
| `project_id` | FK projects, cascade | |
| `pipeline_run_id` | FK pipeline_runs, set null; null for actions and adopted runs | |
| `kind` | `block` \| `action` | |
| `block_id` | str null | node id in the canvas document; null for project actions |
| `block_type`, `block_version` | str, int | `import_data`, 1 |
| `action` | str null | action name when `kind = action` |
| `state` | `queued` \| `waiting_deps` \| `running` \| `waiting_user` \| `done` \| `failed` \| `cancelled` \| `output_removed` | run states; `never_run`, `up_to_date` and `stale` are block states derived in B8a |
| `adopted` | bool | true for runs created by lazy conversion (§6) |
| `activity_id` | str null | the activity it was submitted as (no FK: activities are not project-owned rows) |
| `params_hash` | str | hash of the node's params |
| `fingerprint` | str null | v1 hash (§5.3); null for adopted Predict runs |
| `fingerprint_parts` | JSON | the components, so stale reasons can be named |
| `outputs` | JSON | Import: `{"task_ids": [...]}`; Predict: `{"activity_id": ..., "summary": {...}}` |
| `error` | JSON null | `{code, message, params}`; `code = "interrupted"` when the activity was interrupted |
| `bytes_input`, `bytes_output`, `bytes_tmp` | int | cached sizes, refreshed by B9 |
| `created_at`, `started_at`, `finished_at` | datetime | |

Indexes: `(project_id, block_id, created_at, id)` for the runs table, `(activity_id)` for the hook,
`(project_id, state)` for reconcile, `(pipeline_run_id)` for a pipeline run's block runs;
`pipeline_runs` has `(project_id, created_at, id)` for its list. A CHECK holds the fields of each kind:
`kind = block` needs a `block_id` and no `action`; `kind = action` needs an `action`.

`block_run_inputs`: `id` (integer surrogate key), `block_run_id` (FK cascade), `port`,
`upstream_block_run_id` (FK set null), `upstream_fingerprint` (null for an adopted upstream); unique
`(block_run_id, port, upstream_block_run_id)` and an index on `upstream_block_run_id` for dependents. The
surrogate key replaces the composite primary key, because a primary-key column cannot be set to null
when its upstream run row goes, and lineage keeps the fingerprint then.

`artifacts`: `id`, `block_run_id` (FK cascade), `role` (`input` \| `output` \| `tmp`), `location` (`run` =
under the run folder \| `activity` = inside an activity folder), `path` (relative to the workspace,
unique per block run), `bytes`, `created_at`. `artifacts` is slice 1 (doc 10 §6.2); B4a creates the
table, B4b writes rows.

**Action rows (B12).** An action row records a use, it does not run anything: `POST
/projects/{pid}/actions/{name}` writes one `block_runs` row with `kind = action`, `state = done` at once
(`started_at = finished_at = created_at`), no `activity_id`, no `pipeline_run_id`, `fingerprint = null`,
`fingerprint_parts = {}` and sizes 0. `block_type` and `block_version` hold the block type that owns the
action and its contract version, whether or not a `block_id` is given (`export_prediction_results` is
`predict`, 1); the validated params are kept in `outputs.params` and hashed into `params_hash`. Decision:
**an action gets no run folder and no artifact rows** (`block_run_folder` returns none for
`kind = action`, so `write_run_input` refuses it); a file an action produces is streamed to the client, as
today's exports are. `orchestration/actions.py` holds the registry of known actions (`export_prediction_results`,
params `{activity_id, format: csv | jsonl}`) and `list_run_rows`, the query for block runs and action rows
together (newest first, filters `block_id` and `kind`) that `GET /projects/{pid}/block-runs` (B8a) uses.

**Run states (B4a).** `pipeline/run_states.py` holds the enums and the allowed block-run moves:
`queued` → `running`, `waiting_user`, `done`, `failed`, `cancelled` (a terminal state missed while the
server was down is applied from `queued`); `waiting_deps` → `queued`, `failed`, `cancelled`; `running` →
`waiting_user`, `done`, `failed`, `cancelled`; `waiting_user` → `done`, `cancelled`; `done` →
`output_removed` (Delete output files) or `waiting_user` (Reopen of a human block); `failed`, `cancelled`
and `output_removed` are final (Retry starts a new run). Any other move is refused with
`block_run_invalid_transition` (409). An activity status maps to a run state one to one, except
`interrupted`, which ends the run `failed` with `code = "interrupted"`.

### 2.5 Project columns (0010, B4c)

| Column | Type | Default | Notes |
|---|---|---|---|
| `description` | text null | null | ≤ 2,000 characters; replaces the browser-only description |
| `annotation_types` | JSON | `[]` | stored from S1, chosen from S2 (§5.4) |
| `store_revision` | int | 0 | monotonic (10 §2.11) |
| `deleted_at` | datetime null | null | set by Move to trash (B10) |

The index `uq_projects_active_name` is dropped and recreated with `archived_at IS NULL AND deleted_at IS
NULL`: a project in the trash frees its name. Restore checks the name and refuses with
`project_name_taken` carrying a `suggestion` ("Street scenes (2)"). SQLite drops and creates a partial
index without a table rebuild; the new columns are plain `ADD COLUMN`s.

**What bumps `store_revision`** (one helper `bump_store_revision(session, project_id)` in `projects/`,
called in the same write transaction as the change): import apply (`finalise_import`), class catalogue
changes (`PUT /classes`), and from S2 every write to item states, labels, suggestions and marks. Nothing
else bumps it.

### 2.6 Project models (0012, B13)

Decision (2026-12-26): models stay **workspace-wide** (one row and one blob per model); a project uses a
model through `project_models(project_id FK cascade, model_id FK models cascade, added_at)`, primary key
`(project_id, model_id)`.

- Importing a model from a project context creates the link; the Predict model picker lists the project's
  models and offers "Add a model from this workspace" (links an existing row) and "Import a model".
- **Remove from project** deletes the link only; refused with `model_in_use` (409) while a Predict block of
  the latest canvas picks the model, listing those blocks. The model row and blob stay for other projects.
- Deleting a model from the workspace is not part of slice 1.
- Existing projects: lazy conversion links the models their latest item graph pins (§6).

### 2.7 Not in slice 1

`dataset_versions`, `dataset_members`, `label_snapshots` (S2; the measure set is S2, 11 §4),
`item_states`, `findings`, annotation tables, new `models` columns (S2). Doc 10 §6.2 says so.

## 3. What a run owns in slice 1

Decision (2026-12-26): **no file moves in slice 1.** Run folders are created, activity folders stay where
the runner puts them, and artifact rows link the two.

```text
<workspace>/projects/<pid>/runs/<block_id>/<run_id>/
  input/input.json      resolved inputs: upstream run ids, fingerprints, params, resolved model and graph
  output/               (empty in S1; Train weights, export zips from S2)
  tmp/                  (empty in S1)
```

| Block | input | output | tmp |
|---|---|---|---|
| Import | `input/input.json` (`run`) | none: the output is the task rows listed in `outputs.task_ids` | none |
| Predict | `input/input.json` (`run`) | `activities/<id>/results/` (`activity`) | none |
| Adopted runs (§6) | none | Predict: the results folder of the adopted activity | none |

- Run ids are short (8 lowercase base32 characters, drawn again until no row of the table holds them, so
  unique in every project); the folder is created at queue time by `orchestration/run_files.py` (impure,
  so not in `common/`, which stays pure), which also records artifact rows and caches the sizes: a
  role's total is its run subfolder plus that role's artifacts inside activity folders.
- **Clear temporary files** is offered and shows "No temporary files" (0 bytes) for both S1 blocks.
- **Delete output files**: Predict deletes the results folder, the run becomes `output_removed`, consumers
  turn stale; Import offers no output deletion (its output is the project's data: tasks are handled on the
  Data page). **Delete input files** (Advanced) deletes `input.json` only; Import never touches the source
  folder.
- **Purge** (B10, emptying the trash): `projects/<pid>/`, the activity folders, `activity_records` and
  `events` rows whose `project_id` is the project, its SQLite rows (cascade), and blobs no other project's
  items reference. Model blobs are workspace-wide and stay. Order: write a marker file
  `projects/<pid>/.purging`, delete folders (the marker stays), delete rows, then remove the marker and
  the project folder; a restart finishes a marked purge.
- Doc 10 §6.1 shows this layout (with `input/`); the `activity/` line there is dropped.

## 4. Terminal-state hook and activity kinds

Decision (2026-12-26): **reuse the existing kinds** `data.import` and `workflow.run` with their finalisers;
no `block.*` kind in slice 1. New blocks register `block.<type>` kinds from S2 (10 §5.4).

- **Hook.** `orchestration/event_sink.py` defines `OrchestratingEventSink(inner: EventSink, notify)`. It
  forwards every event to the broker unchanged and, for `activity.done`, `activity.failed`,
  `activity.cancelled` and `activity.interrupted`, hands `(activity_id, status, payload)` to the
  orchestrator's own single-thread queue (never doing database work on the runner thread). `web/app.py`
  builds the broker, wraps it and passes the wrapper to `WorkspaceRuntime`. The finaliser of `data.import`
  has already applied the rows when `activity.done` is published, so Import's outputs are readable.
- **Linking.** Submitting writes the `block_run_id` into the activity params; the block run row is written
  first (`queued`, no activity id), then the activity is submitted, then `activity_id` is stored.
- **Reconcile at start** (after `runner.start()`): for each block run in `queued`, `running` or
  `waiting_deps`:
  1. with an `activity_id`: read `activity_records.status` and apply a missed terminal state;
  2. without one: look for an activity whose params carry this `block_run_id`; link it if found, else
     submit again if its inputs still resolve, else `failed` with `code = "orphaned"`;
  3. `waiting_deps` runs are released when all their upstream runs are `done`.
- An interrupted activity ends its block run `failed` with `code = "interrupted"`; Retry starts a new run.
  Resuming an interrupted Predict activity from the block screen is S2.
- **Pipeline run state** is recomputed on each block-run change: `done` when all ran, `partly_failed` when
  some failed and others finished, `failed` when nothing finished, `cancelled` after Stop.
  Decision (B8a, working decision, open to review): Stop needs a **stored flag**. Runs cancelled by Stop end
  without an error, exactly as a cancel of one block run inside a pipeline run, so the block runs alone
  cannot tell Stop apart, and a Stop after an earlier failure would end `partly_failed`. B8b adds
  `pipeline_runs.stop_requested_at` (datetime null, next free migration), set in the write that cancels,
  and `recompute_pipeline_runs` passes `stopped = stop_requested_at is not None` to `pipeline_run_state`
  (which already takes `stopped`).
- **Release and stop (B5).** A waiting run whose upstream run ended `failed`, `cancelled` or `output_removed`
  never runs: it ends `cancelled`, as does every waiting run after it, with `error.code` `upstream_failed`,
  `upstream_cancelled` or `input_not_ready` and `params.block_id` naming the block that ended without output.
  Runs listed in a cancel (one block run, or Stop of a pipeline run) end `cancelled` without an error. A run
  that cannot be submitted ends `failed` with the service's refusal code, `block_not_runnable` when its block
  has no service, or `internal_error`. The UI translates these codes under `canvas.runErrors`.
- **Submit seam (B5).** `pipeline/launch.py` holds the pure types a block service implements, so block
  folders never import `orchestration/`: `BlockService.launch(LaunchRequest) -> activity_id` submits one
  activity of an existing kind with `request.activity_params(...)` (which adds `block_run_id`), and
  `BlockService.collect(request, activity) -> BlockOutcome` gives the `outputs` and the output artifact paths
  of a done run. `LaunchRequest` carries the run's `input/input.json` and the `outputs` of its done upstream
  runs. `WorkspaceRuntime(block_services=...)` passes the services by block type; B6a and B7 add theirs.
- **Thread and stop (B5).** The orchestrator runs on one thread fed by a queue; API calls (`release`,
  `cancel_block_run`, `cancel_pipeline_run`) enqueue and return a future. Only terminal events move a run,
  so a submitted run stays `queued` until its activity ends; `running` comes from the activity in B8a (§7.1). On
  server stop the orchestrator settles what the stop interrupted but submits nothing new: runs released then
  stay `queued` without an activity and reconcile submits them at the next start. A `running` run without an
  activity and without a linked one is `orphaned` (only a `queued` one is submitted again).

## 5. Block behaviour in slice 1

### 5.1 Import (B6a, B6b)

| Param | Values | Default |
|---|---|---|
| `source_path` | a folder on the server machine (today's path rules) | required |
| `target` | `{"mode": "new", "name": str \| null}` or `{"mode": "existing", "task_id": str}` (B6b) | new, name = folder name (today) |
| `job_size` | 1–1,000 (today's `MAX_JOB_SIZE`) | 50 |
| `sampling` | `{"by": "time", "fps": 1.0}` or `{"by": "every_nth", "n": int}` | by time, 1 frame per second |
| `frame_format` | `jpg` \| `png` | `jpg` |
| `output` | `all_runs` \| `last_run` (10 §2.3) | `all_runs` |
| `predict_only` | bool: "for prediction only" (decision 31) | `false` |

- No upload, no example data (decision 33; it lands once a public dataset's licence is checked), no annotation formats (S2, with the
  annotation tables). `Task <n>` is used only when no folder name is available.
- **For prediction only** (decision 31, B15): the run passes `predict_only` to the `data.import` activity and
  its finaliser stores it on every item it adds (`items.predict_only`, migration 0015), so an import into an
  existing task can add such items next to others. Those items only receive predictions: the measure set
  (S2) and Annotate's queue (S2) leave them out; Predict reads them as any other item. The What to bring step
  shows the option, off by default, and Check repeats it in a note. Task and image lists do not mark them in S1.
- The Import tab **is** the block's parameters; editing it changes the canvas draft, and the Import button
  is Run block, which saves a valid draft first ("Saved as canvas v13"). No save per keystroke.
- Preview stays `POST /projects/{pid}/imports/preview`; it returns `estimated_items` for the video plan line.
- B6b adds items to an existing task: the new items take the positions after its last item and fill new jobs
  after its last job, with the task's own `job_size` (the block's `job_size` is ignored); the jobs and positions
  already there do not change. The run is refused with `import_task_busy` `{task_id}` while another import into
  that task is waiting or running (`block_run_active` stays the per-block code). Applying the same result twice adds once.

### 5.2 Predict (B7)

| Param | Values | Default |
|---|---|---|
| `model_id` | a model linked to the project; optional with a saved item graph | none (`predict_no_model` on run with the implicit graph) |
| `graph` | `{"mode": "implicit"}` or `{"mode": "version", "number": int \| null}` (null = latest at run time) | implicit when a model is picked |
| `scope` | `all` (every item reaching the block) | `all` |

- **Implicit graph** Input → Detect / Classify / Segment → Output for `detection`, `classification`,
  `semantic_segmentation`. Zero-shot models need prompts, so they run only through an item graph; with the
  implicit graph the run is refused with `predict_needs_graph`.
- **Saved item graph without a model.** Decision: a Predict node that runs a saved item graph needs no
  model; the graph names its own models. A model picked anyway must be linked to the project
  (`predict_no_model` otherwise); the pinned `model` is `null` when none is picked.
- **Classes.** Model class names map to project classes by name, case-insensitive. Unmatched model classes
  are dropped and counted in the run summary. When nothing maps, the run is refused with
  `predict_no_class_match`, and Parameters offers **Add the model's classes to the project** (one class
  catalogue write, which bumps `store_revision`).
- The run pins the model id and SHA and the resolved graph version number and hash in `input.json`.
- More than 10,000 items: refused with `predict_too_many_items` (count and limit in params).
- A graph without an Output block: `prediction_no_output` (existing code). Predictions only; pre-annotate
  is S2; run on chosen items is deferred (11 §5).
- Today's exports (`/predictions/{id}/export.csv|jsonl`) stay; the export action row (B12) records the use.

### 5.3 Fingerprint v1 (B8a)

`fingerprint = hash_json({type, version, params_hash, inputs, extra})`, with `inputs` = per port the sorted
upstream block run ids, and `extra` per block:

| Block | `extra` | Not included |
|---|---|---|
| Import | `{"source": normalised source_path, "target": target, "sampling": sampling}` | `store_revision` (every import bumps it, so Import would always be stale) |
| Predict | `{"model": [id, sha256], "graph": [number, content_hash] or "implicit", "store_revision": n}` | — |

A block is **up to date** when its current fingerprint equals its last `done` run's, **stale** otherwise,
**never run** with no run. Stale reasons compare `fingerprint_parts`: `params_changed`, `upstream_ran`,
`store_changed`, `model_changed`, `graph_changed`, `block_version_changed`, `adopted_run`. The moving of a
node changes the canvas hash but not any fingerprint.

Decisions of B8a (working decisions, open to review), in `pipeline/staleness.py` (pure),
`orchestration/fingerprints.py` (database facts, sealing) and `orchestration/state.py` (state read):

- `fingerprint_parts` is exactly `{type, version, params_hash, inputs, extra}` and `fingerprint` its
  `hash_json`. `params_hash` hashes the node's `params` as saved; `inputs` drops ports without a run.
  Import `source` is normalised without touching the disk (separators and `.`/`..` folded; a path with a
  drive or a backslash is compared case-insensitively). A Predict model is `[id, version]` (the model's
  `version` is the SHA-256 of its file); a missing model or item graph version is `null` in its part.
- **Reasons** compare the parts: `version` or `type` → `block_version_changed`, `params_hash` →
  `params_changed`, `inputs` → `upstream_ran`, `extra.model` / `extra.graph` / `extra.store_revision` →
  `model_changed` / `graph_changed` / `store_changed`, any other `extra` key (Import's source, target,
  sampling) → `params_changed`. Reasons are not exclusive (picking another model gives `params_changed`
  and `model_changed`) and are listed in the order above. An adopted run without a fingerprint gives only
  `adopted_run`.
- The **current inputs** of a block are, per linked input port, the last `done` run of each upstream
  block; an upstream block without one adds nothing, so an upstream whose output was deleted
  (`output_removed`) makes its consumers stale with `upstream_ran`.
- **Sealing.** A block run's `fingerprint`, `fingerprint_parts` and the `upstream_fingerprint` of its
  `block_run_inputs` are written **when the run becomes `queued`**, in that same write: by the orchestrator
  when it releases a `waiting_deps` run (`seal_fingerprint`, B8a), and by the run endpoint for runs it
  writes `queued` at once (B8b calls the same function). Only then are the upstream runs done with their
  fingerprints and is `store_revision` the one the upstream Import left; sealing at plan time would leave
  Predict stale right after Run pipeline. The state read never writes.
- **Block state order:** an active run gives its state; else a last finished run that `failed`, was
  `cancelled` or is `output_removed` gives that state; else no `done` run gives `never_run`; else the
  fingerprint gives `up_to_date` or `stale`. The state read never returns `done`; `stale_reasons` is empty
  unless the state is `stale`.

### 5.4 Annotation types and classes in slice 1

Decision (2026-12-26): the S1 new-project form asks only **name and description**. `annotation_types` is
stored (default `[]`) and chosen from S2 (Project settings and the first opening of Annotate), because no
annotation tool exists in S1. Project settings in S1 offers classes **add, rename, colour, reorder,
archive** (today's `PUT /classes`); merge and keys 1–9 are not in S1 (merge is deferred, keys belong to
Annotate).

## 6. Lazy conversion and adopted runs (B11)

- **Trigger.** `POST /projects/{pid}/pipeline/convert`, called by the canvas once when
  `GET …/pipeline/versions/latest` returns 404. Idempotent: the unique `(project_id, number)` makes a
  second call return `{"converted": false}`.
- **No tasks:** nothing is created; the canvas opens empty with first-run cards (decision 24). Item graphs
  stay available to a Predict block added later.
- **Tasks:** canvas v1 = one Import block (`params.adopted = true`, no source; shown "Imported before the
  canvas") with one adopted block run (`done`, `outputs.task_ids` = every task, fingerprint computed, so
  the block is up to date).
- **Tasks and item graphs or past prediction runs:** plus one Predict block linked to Import,
  `graph = {"mode": "version", "number": <latest>}`, model none unless the graph pins one. Every past
  `workflow.run` activity of the project becomes an adopted Predict run (`done`, artifact on its results
  folder, fingerprint null), so Results and Runs and files list them; the block reads **Needs a run** with
  reason `adopted_run` ("Ran before the canvas; run it again to record its inputs").
- Models pinned by the latest item graph get `project_models` links.
- Saved as canvas v1 with note "Created from the project's data".

Gaps closed by B11 (2026-12-27, working decisions, open to review). `orchestration/conversion.py` does all of
the above in one write transaction:

- **Response.** `{"converted": true, "version_number": 1}` when this call saved canvas v1; `{"converted":
  false, "version_number": <latest>}` when a canvas version already exists (whoever saved it), and
  `{"converted": false, "version_number": null}` for a project without tasks. Refusals use the envelope: 404
  `project_not_found`, 409 `project_archived` (an archived project is never converted). No new error code.
- **Model links** are made whether or not a canvas is made: the models pinned by the latest item graph and by
  every item graph version a past prediction ran (its `workflow_version`), when the model row still exists.
- **Predict block** exists when the project has tasks and an item graph or a past prediction. Its `model_id`
  is the first model the latest item graph pins (document order), else null; with no item graph at all its
  graph is `{"mode": "implicit"}`.
- **Node ids and params.** `import_1` at (0, 0) and `predict_1` at (320, 0), edge `e1` on `items`. Every
  param is written (`ImportParams(adopted=True)` and `PredictParams` dumped with their defaults), so the
  fingerprint does not depend on later default changes.
- **Adopted Import run.** One row, `outputs.task_ids` = every task oldest first, `created_at` and
  `started_at` = the oldest task's `created_at`, `finished_at` = the newest's. Fingerprint v1 as §5.3, built with `pipeline/staleness.py` (B8a):
  `parts = {type: "import_data", version: 1, params_hash: hash_json(params), inputs: {}, extra: {source:
  null, target: params.target, sampling: params.sampling}}`, `fingerprint = hash_json(parts)`.
- **Adopted Predict runs.** Only `done` `workflow.run` activities of the project are adopted (failed,
  cancelled and interrupted ones have no results), skipping any whose params carry `block_run_id` or that a
  block run already holds. Each run: `activity_id` set, `params_hash` of the Predict node, `created_at` and
  `started_at` = the activity's `created_at`, `finished_at` = its `updated_at`, `outputs = {activity_id,
  summary}` with `summary` = `item_count`, `scope`, `graph {mode: "version", number, hash}` and the worker
  counts, as far as the activity stored them. One `block_run_inputs` row links it to the adopted Import run
  on `items` with `upstream_fingerprint` null. A run whose results folder is gone is written
  `output_removed` with no artifact row; otherwise one `output`/`activity` artifact on the folder and its
  size cached.

## 7. API contract (slice 1)

All paths are under `/api/v1`. Errors use today's envelope `{"error": {"code", "message", "params"}}`;
every new code gets a row in the status table of `core/errors.py`.

### 7.1 Endpoints

| Method and path | Body / query | Response | Errors | PR |
|---|---|---|---|---|
| GET `/blocks/pipeline` | — | `[{type, version, category, ports: {inputs: [{name, kind, many, required}], outputs: [...]}, params_schema, i18n: {name, description, run_label?}, human, summary_fields, suggested_next}]` | — | B2 |
| POST `/projects/{pid}/pipeline/versions` | `{document, base_number: int \| null, note?}` | 201 version (200 when the hash equals the latest) | 409 `pipeline_version_conflict` `{latest_number}`, 422 `pipeline_invalid` `{issues}` | B3 |
| GET `/projects/{pid}/pipeline/versions` | `cursor`, `limit` | page of summaries | — | B3 |
| GET `/projects/{pid}/pipeline/versions/latest` | — | version | 404 `pipeline_version_not_found` | B3 |
| GET `/projects/{pid}/pipeline/versions/{number}` | — | version | 404 `pipeline_version_not_found` | B3 |
| POST `/projects/{pid}/pipeline/validate` | `{document}` | `{valid, issues}` (drafts may be invalid) | — | B3 |
| POST `/projects/{pid}/pipeline/convert` | — | `{converted, version_number}` | 404 `project_not_found`, 409 `project_archived` | B11 |
| GET `/projects/{pid}/pipeline/state` | — | `{version_number, store_revision, blocks: {<bid>: {state, stale_reasons, progress, eta_seconds, last_run, active_run_id, key_count}}, active_pipeline_run}` (shapes below the table) | 404 `project_not_found` | B8a |
| POST `/projects/{pid}/pipeline/runs` | `{version_number, scope, root_block_id?, block_ids?, skip_block_ids?, dry_run}` | `dry_run`: 200 plan `{blocks: [{block_id, will_run, reasons, flags: {gpu, human, weights, licence}}]}`; else 202 pipeline run | 409 `pipeline_version_conflict` (not the latest), 422 `pipeline_invalid`, 409 `input_not_ready` `{block_id}`, 409 `block_run_active`, 409 `pipeline_run_active`, 422 `predict_no_model`, 422 `predict_no_class_match`, 422 `predict_too_many_items`, 422 `prediction_no_output` | B8b |
| GET `/projects/{pid}/pipeline/runs` and `/runs/{run_id}` | `cursor`, `limit` | page of pipeline runs, newest first / run with `block_runs` (run rows, oldest first) | 404 `pipeline_run_not_found` | B8a |
| POST `/projects/{pid}/pipeline/runs/{run_id}/cancel` | — | run | 409 `pipeline_run_finished` | B8b |
| GET `/projects/{pid}/block-runs` | `block_id`, `kind`, `cursor`, `limit` | page of run rows (block runs and action rows, newest first) | 422 for an unknown `kind` | B8a |
| GET `/projects/{pid}/block-runs/{id}` | — | run row with `artifacts: [{id, role, location, path, bytes, created_at}]` and `inputs: [{port, upstream_block_run_id, upstream_fingerprint}]` | 404 `block_run_not_found` | B8a |
| POST `/projects/{pid}/block-runs/{id}/cancel` | — | run | 409 `block_run_finished` | B8b |
| GET `/projects/{pid}/block-runs/{id}/dependents` | — | `[{block_run_id, block_id, kind}]` | — | B9 |
| POST `/projects/{pid}/block-runs/{id}/files/clear-tmp` · `/delete-output` · `/delete-input` | — | run | 409 `block_run_active`, 409 `model_is_current` (S2) | B9 |
| GET `/projects/{pid}/storage` | — | `{bytes_input, bytes_output, bytes_tmp, bytes_items}`; `bytes_items` sums the cached `tasks.blob_bytes` (a blob shared by two tasks counts once per task) | — | B9 |
| POST `/projects/{pid}/actions/{name}` | `{block_id?, params}` | 201 action row (2.4) | 404 `action_not_found`, 409 `project_archived`, 422 `validation_error` | B12 |
| GET `/projects` | `q`, `state`, `sort`, `cursor`, `limit` | page with `{description, counts, labeled_share, pipeline_state, bytes, updated_at}`; `pipeline_state` and the `state` filter read the `project_states` cache (recomputed in the write that changes runs, the canvas, models or the project; an unknown word is computed live), filtered in SQL before paging | — | B14 |
| POST `/projects`, PATCH `/projects/{pid}` | `{name, description?}` | project | 409 `project_name_taken` | B4c |
| GET `/projects/{pid}/delete-impact` | — | `{tasks, items, runs, bytes, active_activities}` | — | B10 |
| POST `/projects/{pid}/trash` | — | project | 409 `activity_running` | B10 |
| GET `/trash` | `cursor` | page of trashed projects with sizes (cached when moved to the trash) | — | B10 |
| GET `/trash/summary` | — | `{projects, bytes}`: count and total size of the trash in one call | — | issue 355 |
| POST `/projects/{pid}/restore` | `{name?}` | project | 409 `project_name_taken` `{suggestion}`, `project_purge_pending` | B10 |
| GET `/projects/{pid}/delete-impact` | — | `{tasks, items, runs, bytes, active_activities}` | — | B10 |
| DELETE `/projects/{pid}` | — | 204 (purge) | 409 `project_not_in_trash`, `activity_running` | B10 |
| POST `/trash/empty` | — | 204 | 409 `activity_running` | B10 |
| GET `/projects/{pid}/models` | — | linked models | — | B13 |
| PUT `/projects/{pid}/models/{model_id}` | — | 201 link (200 if present) | 404 `model_not_found` | B13 |
| DELETE `/projects/{pid}/models/{model_id}` | — | 204 | 409 `model_in_use` `{blocks}` | B13 |
| GET `/projects/{pid}/models/{model_id}/implicit-graph` | — | `{document, content_hash, dropped_classes}`: the graph Predict runs with this model ("Edit as graph") | 422 `predict_no_model`, `predict_needs_graph`, `predict_no_class_match` | issue 308 |
| POST `/models/import` | `project_id` query (optional) | model; links it when given | existing | B13 |

**State payload (B8a, settled).** `version_number` is the latest canvas version (null before the first
save, then `blocks` is `{}`). Each block: `state` (a block state of 12 §1.6, order in §5.3), `stale_reasons`
(§5.3 codes), `progress` (0–1 while `running`, else null), `eta_seconds` (null in slice 1: activities
record no start time), `last_run: {id, state, finished_at, error: {code, message, params} | null} | null`
(newest finished run; its error code is translated under `canvas.runErrors`), `active_run_id` (newest
unfinished run), `key_count` (Import: items of the tasks in the last done run's `outputs.task_ids` that
still exist; Predict: the items predicted without error, `outputs.summary.done` from the worker's counts; else null). `active_pipeline_run: {id,
state: "running", scope, root_block_id, version_number, created_at} | null` (the newest running one).

Decision (B8a, working decision, open to review): **`running` is derived at read time**, not stored. A
`queued` (or `running`) block run whose linked activity is `running` is reported `running` with the
activity's progress, in the state payload and in every run row the reads above return; the stored row stays
`queued` until the terminal event. Extending the sink to `activity.started` would add one write per start
for a value the read must look up anyway (progress lives on the activity). B8b's `block_run.updated`
events derive it the same way.

Decisions of B8b (working decisions, open to review), in `orchestration/planning.py` and
`orchestration/run_start.py`: blocks run in topological order, independent blocks in document order; Run
pipeline (`all`) leaves an up-to-date block out (`will_run` false, reason `up_to_date`) unless a block
before it runs; unticked `skip_block_ids` are listed with reason `skipped`; a dry run applies every refusal,
so the preview shows what Run would refuse; `input_not_ready` names the block and the `port`,
`upstream_block_id` or `field` at fault; the refusal strings live under `canvas.runRefusals`; a plan in
which nothing runs is stored as a pipeline run that is `done` at once; `flags.weights` and `flags.licence`
are false in slice 1. Live events are published after the write commits (a session listener), so every
writer, the canvas save included, publishes without extra calls.

Human-block `done` and `reopen` endpoints and the measure-set endpoints are S2 and are written in the S2
contract. Move to trash refuses while an activity of the project runs (the Home spec's rule); it never
cancels for the user.

Decision (working decision, open to review): delete for good and Empty trash are refused with
`activity_running` while any activity in the workspace is waiting or running, since an import stores a
blob before its rows list it. A restore is refused with `project_purge_pending` once a purge has started.

### 7.2 Error codes

| Code | HTTP | Meaning | Slice |
|---|---|---|---|
| `pipeline_version_conflict` | 409 | base number is not the latest | S1 |
| `pipeline_invalid` | 422 | save or run of an invalid document | S1 |
| `pipeline_version_not_found`, `pipeline_run_not_found`, `block_run_not_found`, `action_not_found` | 404 | | S1 |
| `pipeline_cycle`, `port_kind_mismatch`, `port_single_link` | issue codes | validation issues (10 §3.18) | S1 |
| `pipeline_invalid_document`, `pipeline_schema_too_new`, `pipeline_duplicate_node_id`, `pipeline_duplicate_edge_id`, `pipeline_unknown_block`, `pipeline_unknown_node`, `pipeline_unknown_port`, `pipeline_duplicate_link` | issue codes | document shape, newer schema, repeated ids, unknown blocks, nodes and ports, the same output linked twice to one input (B1) | S1 |
| `input_not_ready` | 409 | an upstream block never ran (also Evaluate with no measure set: `evaluate_no_measure_set`, S2) | S1 |
| `block_run_active` | 409 | this block already has an active run | S1 |
| `pipeline_run_active` | 409 | the project already has an active pipeline run | S1 |
| `pipeline_run_finished`, `block_run_finished` | 409 | cancel after the end | S1 |
| `import_no_source`, `import_task_busy`, `import_result_missing` | run error | §5.1: no source folder, another import is adding to the same existing task (`{task_id}`), a done import that names no task; Import also ends with today's `path_unsafe`, `validation_error` and `task_not_found` | S1 |
| `predict_no_model`, `predict_no_class_match`, `predict_too_many_items`, `predict_needs_graph` | 422 | §5.2 | S1 |
| `prediction_no_output` | 422 | existing code, kept | today |
| `model_in_use` | 409 | Remove from project while a Predict block picks it | S1 |
| `model_is_current` | 409 | Delete output files of the current model version | S2 |
| `activity_running` | 409 | Move to trash while an activity of the project runs; delete for good or Empty trash while any activity runs | S1 |
| `project_purge_pending` | 409 | restore once a purge has started | S1 |
| `project_name_taken` | 409 | with `suggestion` on restore | today + S1 |
| `project_not_in_trash` | 409 | delete for good outside the trash | S1 |
| `split_no_measure_set`, `split_no_labels`, `split_groups_incomplete`, `measure_set_mismatch`, `evaluate_no_measure_set`, `label_check_in_sample`, `licence_required`, `weights_consent_required`, `label_conflict`, `dataset_part_empty` | | defined in doc 10 §3.18 and the S2–S4 specs | S2–S4 |

Decision (2026-12-27, working decision, open to review): **an unlinked required input does not block saving
a canvas version.** A draft canvas is built step by step, so validation on save reports only the issue codes
above. The missing link blocks running that block, refused with `input_not_ready` `{block_id}`, and the canvas
shows it as a warning on the block. Block parameters follow the same rule in slice 1: saving checks the graph,
and running a block checks its parameters, so a saved node may still lack Import `source_path` or Predict
`model_id`.

Retired, never used: `train_needs_split`, `foundation_no_split`, `label_check_geometry_only`, `run_active`,
`predict_no_output`.

### 7.3 Live events

On today's `GET /api/v1/events` stream (one `EventSource`):

| Type | Data | Coalescing |
|---|---|---|
| `block_run.updated` | `{project_id, block_id, block_run_id, pipeline_run_id, state, progress, eta_seconds, message}` | 0.5 s per `block_run_id` (the broker gains a coalescing key; today it keys by activity id) |
| `pipeline_run.updated` | `{project_id, pipeline_run_id, state}` | none |
| `pipeline.saved` | `{project_id, number}` | none (another tab saved) |

Activity events are unchanged. The client resyncs with `GET …/pipeline/state` after a gap (the broker's
existing `events_after` gap flag).

Stored `events` rows are kept for 30 days and at most 50,000 rows; older rows are pruned once at startup
(issue 355).

### 7.4 URL parameters (frontend)

Canvas: `node=<bid>`, `panel=parameters|lastrun`, `view=list`, `v=<number>` (read-only old version). Block
screen: tabs are path segments (12 §5), `run=` is never used (the open run is `/results/runs/:runId` or a
row of `files`). Dialogs are never in the URL.

## 8. Document and adapter shapes

### 8.1 Pipeline document (B1)

```json
{
  "schema_version": 1,
  "nodes": [
    {"id": "import_1", "block": "import_data@1", "title": null,
     "params": {"source_path": "D:/clips", "target": {"mode": "new", "name": null}},
     "ui": {"position": {"x": 0, "y": 0}}},
    {"id": "predict_1", "block": "predict@1", "title": null,
     "params": {"model_id": "m_123", "graph": {"mode": "implicit"}}, "ui": {"position": {"x": 320, "y": 0}}}
  ],
  "edges": [
    {"id": "e1", "source": {"node": "import_1", "port": "items"},
     "target": {"node": "predict_1", "port": "items"}, "binding": null}
  ]
}
```

- Same shape as the workflow document, minus `class_set`, plus `title` (null = "Import 2" numbering) and an
  edge `binding` reserved for `model` links (`null` or `"current"`, S2; always null in S1).
- `pipeline/` owns its own issue type and codes (§7.2); it imports `hash_json` from `workflow/hashing.py`.
- Port kinds in S1: `items`, `model`, `predictions`; `findings`, `dataset`, `metrics` arrive with their
  blocks. A golden JSON fixture is shared with the frontend.

### 8.2 `GraphAdapter` and versions adapter (F3, F4b)

```ts
// graph/types.ts — pure, no React
export interface GraphPort { name: string; kind: string; many: boolean; required: boolean }
export interface GraphNode { id: string; type: string; title: string; position: { x: number; y: number };
  inputs: GraphPort[]; outputs: GraphPort[] }
export interface GraphEdge { id: string; source: { node: string; port: string };
  target: { node: string; port: string }; dashed: boolean }
export interface GraphModel { nodes: GraphNode[]; edges: GraphEdge[] }

export interface GraphAdapter<TDoc> {
  toGraph(doc: TDoc): GraphModel;                          // catalogue resolved by the adapter
  applyEdit(doc: TDoc, edit: GraphEdit): TDoc;             // add, remove, connect, move, rename
  kindsConnect(out: GraphPort, input: GraphPort): boolean;
  newNode(type: string, position: { x: number; y: number }, doc: TDoc): TDoc;
}
// graph/react: <GraphCanvas adapter=… renderNodeBody={(node) => ReactNode} />  (body slot stays in React)

// graph/state/versions.ts — pure, no React
export interface SavedVersion<TDoc> { version: Version<TDoc>; created: boolean }  // 201 → true, 200 (same hash) → false

export interface VersionsAdapter<TDoc> {
  draftKey(projectId: string): string;                     // "vwb.pipelineDraft.<pid>", "vwb.workflowDraft.<pid>"
  latest(projectId: string): Promise<Version<TDoc> | null>;
  get(projectId: string, number: number): Promise<Version<TDoc>>;
  save(projectId: string, body: { document: TDoc; baseNumber: number | null; note?: string | null }): Promise<SavedVersion<TDoc>>;
  validate(projectId: string, document: TDoc): Promise<ValidationResult>;
  conflictCode: "workflow_version_conflict" | "pipeline_version_conflict";
  invalidCode: "workflow_invalid" | "pipeline_invalid";      // save refused because the graph has issues
  isDocument(value: unknown): value is TDoc;               // shape check of a stored draft (untrusted)
  saveKey(projectId: string): readonly unknown[];          // mutation key, so a screen can tell a save is in flight
  cacheSaved(client: QueryClient, projectId: string, version: Version<TDoc>): void;  // caches it as the latest
}
```

The workflow editor gets `workflowVersions` and the canvas `pipelineVersions` (both built with `versionsAdapter`
from their version calls); `useVersionedDraft`, `useEditorLeaveGuard` and `useSaveVersion` of `graph/state` take a
`VersionsAdapter`, so both editors share one tested implementation. `save` returns whether a version was created,
so the save says "No changes since canvas v3." for a 200 and keeps the number. The canvas saves only through this
path (F8c removed the older `useSavePipeline` hook); saving checks the graph only, and run warnings never stop it.

## 9. Shared code and rule tests

- **Versioned documents (B3).** `projects/versioned_documents.py` holds `VersionedDocumentService` (save
  with equal-hash reuse and base check, get, latest, list, clean note) parametrised by the table, a
  validator and the three error codes; `storage/versioned_tables.py` holds `VersionedDocumentMixin` for
  both tables; `web/api/versioned_documents.py` builds the five routes for a prefix. `workflow_versions.py`
  and its router become thin configurations, behaviour and tests unchanged (done first inside B3), so
  `test_duplicates.py` passes.
- **Layers (B0)** in `tests/rules/test_layers.py`: `common` 0 (pure), `pipeline` 3, `blocks` 3,
  `orchestration` 3, `web` 4. A new test in the same file adds the pipeline rules: `pipeline/` and
  `common/` import no `storage`, `activities`, `web`, `projects`, `tasks` (only `common`, `core`,
  `workflow.hashing` and themselves); `blocks/<id>` never imports another block or `orchestration`;
  `web` imports blocks only through `blocks/_registry.py`. `WORKER_SHARED_LIBRARIES` is unchanged in S1
  (no new worker).
- **Routers (B0).** `web/routers.py` lists the API routers; `create_app` iterates it, so each PR adds one
  line there instead of editing `create_app`.
- **Frontend (F1).** ESLint `no-restricted-imports` per folder and `frontend/tests/rules/layers.test.ts`
  enforce 12 §4; each new module gets mirror tests.
- **Mirror rule.** Every new Python module, including manifest-only files, gets its mirror test.

## 10. Route ownership

| Route | Owner PR | S1 content |
|---|---|---|
| `/p/:pid` → `/p/:pid/canvas` | F8a | canvas |
| `/p/:pid/blocks/:bid/*` | F12 (frame), F13, F14, F15 | Import tabs `import`, `tasks`, `images`, `files`; Predict `results`, `graph`, `parameters`, `files` |
| `/p/:pid/data/tasks`, `/data/tasks/:taskId`, `/data/images` | F13 | project-wide Data: today's tasks list and task detail, plus the images list; measure set from S2 |
| `/p/:pid/settings` | F18 | one page, in-page anchors |
| `/p/:pid/data/import` → first Import block's `/import`, else canvas | F13 | redirect |
| `/p/:pid/workflow*`, `/p/:pid/deploy/predict*` | F14, F15 | redirects (12 §5) |
| App pages `/settings/*` and `navigation/pages.ts` app-scope entries | F19 | kept until Home settings land; F19 deletes only project-scope placeholders |
| Sidebar Models | S2 | not in S1; imported models are in Project settings |

## 11. Open questions

- **Open question:** is the 10,000-item cap per Predict run acceptable for slice 1, or should Predict split
  a larger scope into several activities? Working proposal: keep the cap and say so in the refusal.
- **Open question:** should an Import into an existing task (B6b) ship in slice 1 or slip to slice 2?
  Working proposal: slice 1, last in its group; the smoke test does not need it.
