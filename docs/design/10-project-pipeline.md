# 10 — Project pipeline: a canvas of task blocks

Status: **proposal for review** (2026-12-26), consolidated after three rounds of panel review (architecture,
data science, product; simplification, ML research; UX/UI, end users, frontend). Prepared with AI
assistance; every proposal here needs review before it becomes binding. Only the decisions listed in §0 are
binding; everything marked "working proposal" is open to review.

Companion documents: [11-delivery-plan.md](11-delivery-plan.md) (slices S1–S5, slice 1 PRs, deferred list;
replaces the former milestones M0–M10) and [12-ui-conventions.md](12-ui-conventions.md) (vocabulary, verbs,
version names, states, shared components, layering, routes, density). Screen specs live in
[screens/](screens/).

## 0. Decisions (2026-12-26)

Restated in English; everything else in this document is a proposal.

1. **No fixed pipeline.** A flexible, scalable, modular system; the wizard's template step is not
   what was asked for.
2. **Home screen** creates a project and lists the existing ones; what else it needs is checked in
   its screen spec ([screens/home.md](screens/home.md)).
3. **A project is a canvas of blocks** the user drags and links. Blocks are **tasks**.
4. **Import** brings images and/or annotations and splits them into **tasks and jobs** as in the
   earlier projects (a job is 50 images or 50 frames, assignee optional). A project holds several
   tasks; the user imports many times. (The "assignee optional" clause is superseded by decision 26.)
5. **Curation** (quality, duplicates, …) is inspired by CL and activelabel. **Removing an image
   removes its annotations.**
6. **Annotation like in CL:** boxes, polygons, masks, SAM click-to-segment, model suggestions
   accepted / corrected / rejected, label provenance.
7. **Processing options in any order**, one able to follow another.
8. **train/val/test split only for traditional (classic) models;** foundation models do not need it.
9. **Training chosen by type** (traditional = activelabel models with splits; foundation = CL
   models), then family and kind; a project mixes both.
10. **Retraining is part of the pipeline,** e.g. foundation versions first, a traditional model once
    more data is annotated.
11. **The user runs one block or the whole pipeline.**
12. **Intermediate data in a tmp area** with a remove button; each block's **input and output** kept,
    also removable; all of it removed when the project is deleted.
13. **activelabel mirrors CL:** take from activelabel only what CL lacks and is worth using.
14. **Almost entirely mirrored on CL and activelabel, maximum reuse.** Each block wraps an existing
    CL module (activelabel where CL lacks it) with the least adaptation, keeping behaviour,
    defaults, thresholds, review flows, file formats and screen patterns unless the block model
    forces a change; every block below says where and why it deviates. The new parts are the
    canvas, the orchestration and the glue.
15. **Fully organised code, no duplication:** each block in its own subdirectory, shared code in a
    common directory; the layout is defined in §9.

16. **The canvas only composes the order of the blocks** (drag and link). **Each block opens its own
    full screen with its data** (the "block screen"), results and actions (curation, annotation, split,
    training, prediction, ...). The block screen is the main place to work; the canvas is the map.
17. **Curation removal: both.** Manual review by default (CL), plus an optional rule that may only
    exclude (reversible), never delete for good.
18. **One canvas per project, with branches** for experiments (working reading: parallel paths inside the
    canvas plus its saved history, §2.1).
19. **Retraining and the per-item inference graph.** Decided: retraining re-runs the Train block (no
    loop on the canvas); the per-item inference graph lives in the Predict block's own screen (today's
    editor), as recommended in §4 and §5.
20. **Ultralytics YOLO is offered behind a licence acceptance** (AGPL-3.0), as in activelabel. The
    licence still needs a check by HBR's legal team before release.
21. **Deleting a project moves it to a trash first;** emptying the trash removes everything (data,
    inputs, outputs, temporary files), as in CL.
22. **First usable delivery and slice order.** Slice 1 = the canvas running today's Import and Predict
    (plumbing, no new ML); slice 2 = the CL foundation loop (import, review, annotate, train foundation,
    evaluate, predict); then curation depth; then traditional models and the comparison; extras deferred
    ([11-delivery-plan.md](11-delivery-plan.md)).
23. **One shared measure set.** CL's "kept to measure" set is the test for all models; no model trains on
    it. Traditional Split uses it as its test part (no separate test % and no lock toggle). Whole videos go
    together. In unlabelled projects it is drawn at random before labelling. It grows only by appending.
    Evaluate refuses to compare versions measured on different sets (§2.9).
24. **A new project's canvas opens empty, with guidance:** CL first-run cards, example data as an Import
    source, one suggested next block. Never pre-filled.
25. **Small features are buttons inside block screens,** each use recorded as an action row: class
    balance (a view), export dataset, export model, active-learning pick. Select items and Evaluate stay
    blocks (§2.12, §3.1).
26. **Version 1 is single-user:** no named annotators, assignees, roles, QA sampling or agreement metrics
    (a later version).
27. **Portuguese removal words as in CL:** "Ignorar" (reversible exclude), "Mover para a lixeira",
    "Apagar de vez", "Limpar" (temporary files), "Dispensar" (a finding); never "Excluir".
28. **Block names are translated in pt** (Importar, Revisar, Anotar, Treinar, Avaliar, Predizer…);
    technical terms (split, SAM, embedding, recall, task, job) stay in English; the UI says "bloco",
    never "etapa" or "stage".
29. **SAM also works in detection projects:** click → SAM contour → a box the user adjusts.
30. **The user sets the measure share** per project when the set is drawn (default 20 % as CL, floor 10
    per class); changing it later makes a new measure set version that only grows by appending.
31. **Import has a "for prediction only" option**, off by default: those images only receive
    predictions and stay out of the measure set and Annotate's queue.
32. **Target size: 100,000 images per project on one machine** for tests, performance budgets, grids
    and lists.
33. **Example data comes from a public dataset** with a permissive licence, downloaded on request with
    the licence and attribution shown (as CL's example project), never bundled. Which dataset is chosen
    after its licence is checked.

## 1. Summary

**Today.** A project has one **per-item inference graph** (Input → Detect → filters → Crop →
Classify → Output) edited in the workflow editor (`frontend/src/workflow/`) and run over items from
the Predict page or on one item with "Test on a sample". Data (tasks, jobs, import) has its own
pages; curation, annotation, splits and training are placeholders with no backend for annotations,
dataset versions or training; the New project wizard asks for a template (#142) that fixes the graph.

**Target.** A project is a **pipeline canvas** of **task blocks** working on whole datasets — Data
(Import, Select items), Curation (Quality, Duplicates, Outliers, Label check, Review images), Labeling
(Annotate), Inference (Predict), Datasets (Split), Models (Train, Evaluate). Small features are
**actions** inside block screens (decision 25): class balance, export dataset, export model and the
active-learning pick ("Most useful first" in Annotate). The **measure set** is a project resource shared
by every model (decision 23). The user drags blocks from a palette, links them, and runs one block, a
block and its downstream, or the whole pipeline.

**What changes:**

| Today | Target |
|---|---|
| The workflow is the per-item inference graph | The pipeline is the project. The per-item graph becomes the **inside of a Predict block** (§4) |
| The New project wizard has a template step | No template step. A new project opens on an empty canvas with first-run cards (decision 24) |
| Data, Predict and placeholder pages in a stage sidebar | Block screens opened **from a block**: tasks and jobs from Import, the review grid from Review images, the annotator from Annotate, results from Predict, the model card from Train |
| No annotations, dataset versions or training | Ported from CL (annotations, curation, foundation training, versions, measure set, learning loop) and activelabel (splits, traditional training, extra curation, formats) |
| Activities queued one by one | A pipeline run turns blocks into block runs; the orchestrator submits each block's activity once every upstream run is done (release model, §5.4) |

**Unchanged:** the activity queue (light / io / net / cpu / gpu:N, cancel, resume, reorder), the
worker JSON-lines protocol, SQLite with the server as only writer, the pure `workflow/` engine and
its editor (same code, new home, §9), tasks, jobs, items and item groups.

## 2. Concepts and data model

### 2.1 Glossary

- **Project** — classes, annotation types (as in CL `project.json`), the data store (tasks, jobs,
  items, annotations) and one pipeline.
- **Pipeline** — a versioned document of blocks, params and links; a **DAG** (retraining: §5.5). One
  canvas per project (decision 18). Working proposal: "branches" are parallel paths inside that canvas
  plus its saved history (canvas v<N>); there is no fork-and-merge of whole canvases.
- **Block** — an instance of a block type (`import_data@1`, `train_foundation@1`…) with params and typed
  **dataset-level ports**. Its params are part of the pipeline document wherever they are edited (§7).
- **Block run** — one execution: input fingerprints, params hash, activity, state (§5.3), output
  manifest, sizes. A **pipeline run** groups the block runs started together. An **action row** is a block
  run without a node (§2.12).
- **Item store** — the project's live items and annotations, shared by every block exactly as CL's
  jobs share one project store. Blocks never copy images: ports carry **references** (item ids plus
  fingerprints). Curation and annotation change the store in place through CL's rules (ignore,
  trash, delete for good, label revisions). Item states are project-wide: an image ignored on one path
  is ignored on every path of the canvas. Import copies files into the content-addressed blob store
  (deduplicated by SHA-256), as today.
- **Dataset version** — a **frozen** set of members with their **label content** (§2.8): kinds
  `measure_set`, `split`, `train_snapshot`, `export`.
- **Measure set** — CL's "kept to measure" images, one per project, the test of every model (§2.9).
- **Group map** — one union of video, exact SHA, dhash and embedding groups used by every draw, split,
  compare and bootstrap (§2.10).
- **Model version** — a Train output mirroring CL `models/m<N>/`: immutable card, fingerprints,
  training snapshot, measure-set version, status (candidate, current, archived, imported), parent and
  lineage. The first version of a project becomes current at once; later ones start as candidates.
- **Artifact** — a file or folder a block run keeps, with role `input`, `output` or `tmp` (§6).
- **Words.** UI words, verbs, state names and version names follow
  [12-ui-conventions.md](12-ui-conventions.md) §1.

### 2.2 Dataset-level port kinds

These ports are separate from the per-item kinds of `workflow/ports.py`: image, detections and the
rest. The two sets never mix on one canvas (§4).

| Kind | Carries | Produced by | Notes |
|---|---|---|---|
| `items` | A set of item ids from the store, plus its `membership_fp` and `content_fp` (§2.11) | Import, Select items, Review images, Annotate, Predict (pre-annotate) | An input accepts **several links** (union, deduplicated). Sets are fingerprinted by sorted ids; order matters only for ranked outputs |
| `findings` | Per-item or per-object findings of one check, with thresholds applied when read (CL) | Quality, Duplicates, Outliers, Label check | Read by Review images and by the Data filters |
| `dataset` | A frozen dataset version, with or without split parts | Split; Select items with "Freeze" on (an external test set for Evaluate) | Traditional Train requires one with parts |
| `model` | A model version, or "the current version of block X" (pinned at plan time per pipeline run) | Train; a project model picked in Predict or Evaluate parameters (existing `models` table) | Predict, Evaluate and Annotate read it |
| `predictions` | One prediction run (a `workflow.run` activity and its results folder; there are no prediction tables) | Predict | Evaluating predictions is deferred (11 §5) |
| `metrics` | A metrics report with `n` and intervals | Evaluate | Shown in the block screen |

Exported files (dataset zip, ONNX, class balance report) are **outputs of action rows**, not ports
(§2.12).

### 2.3 Tasks and jobs (decision 4)

Rules mirror CL `projects/tasks.py`, activelabel `workspace/tasks_store.py`, this repo's D13 and
`tasks/splitting.py`:

- Every item belongs to exactly one **task**; a task is never empty (CL: a task whose last image is
  removed is removed). A task is split into **jobs** of `job_size` (default 50 images, or 50 frames of
  one video segment); stored job lengths keep a job's items when others leave. A job has a stage
  (annotation / validation / accepted) and a state, as today. Version 1 is single-user (decision 26):
  no assignee is shown and, as a working proposal, the UI shows one **Mark job done** per job (stored as
  stage *accepted*); the validation stage returns with the team version.
- **Each Import run** creates a **new task** (default, as CL "every import makes a new one", named
  `Task <n>` unless named) or **adds to an existing task**, whose new items go into new jobs at its
  end. Working proposal: any task, not only an open one as CL's `ImportTarget.task_id`. The default name is
  the folder name (today's behaviour); `Task <n>` only when there is none
  ([13-slice1-contracts.md](13-slice1-contracts.md) §5.1).
- **Several Import blocks** may sit on one canvas (one per source or camera). An Import output is,
  by param, the items of all tasks the block created (default) or of its last run only.
- **Video.** The Import plan states the frame count before importing ("About 36,000 frames from 100
  clips") and, as a working proposal, the default sampling is by time (one frame per second) rather
  than every N-th frame.
- **Relations.** Annotation is organised by job; curation findings are per item and filterable by task
  or job; delete for good removes the item from its job and task; Split can **group by task**
  (activelabel `GROUP_MODES`: none, task, cluster, folder, csv) so a whole task (one site, one day) lands
  in one part. Working proposal: a version takes labels from every job, not only accepted ones; labels
  with source human, corrected or confirmed count, pre-annotations never.

### 2.4 Annotations, provenance and negatives (from CL)

CL `labeling/labels.py` ported to the 03-architecture §3.1 entities (REGION, LABEL, SUGGESTION):
each label has a `source` (`human`, `corrected`, `confirmed`, `accepted_batch`), a revision and a
light history, and a model never overwrites a person. Suggestions carry Likely / Uncertain /
Don't-know levels and never count as labels; batch-accepting Likely suggestions does not count as
training by default (CL), with "Also use as examples" per batch; bulk accept or reject by score range
with a backup comes from activelabel `annotations/bulk.py`. Every suggestion records the item-graph
version and the pinned model versions that produced it. Deviation: tables instead of one JSON per image
(D2), same fields and rules.

**Negatives.** An image with no boxes is *unknown*, never a negative, until it is marked. The marks are
CL's: `complete` (every object of the project's classes is drawn; the rest is background) and `absent`
(these classes are not here), as in CL `labeling/labels.py`; activelabel's "no objects" background
images map to `complete` with zero regions. Split, Train and Evaluate count only labelled or marked
images. The marks are in the first annotation tables (S2), because adding them later needs a data
migration.

### 2.5 Item states and removal (decision 5, words of decision 27)

States *active*, *ignored* (CL "excluded"; reasons duplicate, blurry, unusable, off_topic, other; source
manual or `auto` with the rule and the findings run id) and *trashed* (restorable, labels kept), as CL
`data/media/exclusions.py` and `image_trash.py`. **Delete for good** (or emptying the trash) runs the
removal listeners (CL, activelabel `workspace/image_removal.py`): labels, suggestions, tags, findings,
exclusions, embeddings, and the file when no other project uses it. It shows the impact preview first
(activelabel `images/delete-impact`, extended with the measure set, dataset versions and models it
touches). It also purges the item's label snapshots from every dataset version, which is then marked
**incomplete (n images deleted)**; no hidden copy of deleted labels is kept. **Ignore** is reversible and
keeps the annotations, hidden from learning and counts. So "removing an image removes its annotations"
means delete for good or emptying the trash; ignoring and trashing never do. Review defaults to
**Ignore**; delete for good is a second, explicit step behind the impact preview.

### 2.6 Lineage

Every block run records its input fingerprints and the runs that produced them, giving an exact
chain (Import run → Quality findings → Review → split v3 → Train run → snapshot 12 → m7 → Predict run).
Model versions point to their training snapshot and their measure-set version; split versions point to
the measure-set version they used and keep activelabel's `base_version`; model cards keep CL's parent
and lineage (`ml/versions/lineage.py`), plus seed, params, weights SHA and revision, family version,
package versions, device and AMP. One recursive query answers "which data, labels and measure set
produced m7".

### 2.7 Entities

```mermaid
erDiagram
  PROJECT ||--o{ PIPELINE_VERSION : "canvas vN (no pipelines table)"
  PIPELINE_VERSION ||--o{ BLOCK : contains
  BLOCK ||--o{ BLOCK_RUN : "runs as"
  PROJECT ||--o{ BLOCK_RUN : "action rows (block optional)"
  PIPELINE_RUN ||--o{ BLOCK_RUN : groups
  BLOCK_RUN ||--o| ACTIVITY : "submitted as"
  BLOCK_RUN ||--o{ ARTIFACT : "input / output / tmp"
  BLOCK_RUN ||--o{ BLOCK_RUN_INPUT : "upstream run + fingerprints"
  PROJECT ||--o{ PROJECT_MODEL : "links workspace models"
  PROJECT ||--o{ TASK : contains
  TASK ||--o{ JOB : "split into"
  TASK ||--o{ ITEM : contains
  ITEM ||--o{ REGION : has
  REGION ||--o{ LABEL : "classified by"
  ITEM ||--o{ SUGGESTION : "per model run"
  ITEM ||--o{ FINDING : "latest per check"
  ITEM ||--o{ ITEM_GROUP : "group map"
  BLOCK_RUN ||--o{ FINDING : wrote
  BLOCK_RUN ||--o| DATASET_VERSION : creates
  DATASET_VERSION ||--o{ DATASET_MEMBER : "item, part, label snapshot, group key"
  DATASET_MEMBER }o--|| LABEL_SNAPSHOT : "content-addressed"
  DATASET_VERSION ||--o| DATASET_VERSION : "base (inherit)"
  BLOCK_RUN ||--o| MODEL_VERSION : "Train creates"
  MODEL_VERSION }o--|| DATASET_VERSION : "training snapshot"
  MODEL_VERSION }o--|| DATASET_VERSION : "measured on (measure set)"
  MODEL_VERSION ||--o| MODEL_VERSION : parent
  BLOCK ||--o| ITEM_GRAPH : "Predict holds (sub-graph)"
```

### 2.8 Dataset versions: one table, label content frozen

One mechanism for "what a model saw or was measured on" (panel consensus; it replaces three freeze
mechanisms):

- `dataset_versions(id, project, number, kind, base_version, seed, group_basis, options, fingerprint,
  incomplete_count)` with `kind` ∈ {`measure_set`, `split`, `train_snapshot`, `export`};
  `dataset_members(version, item, part | null, label_snapshot_hash, group_key)`;
  `label_snapshots(hash, json)`, content-addressed and shared across versions, so storage stays small.
- Members point to **label content**, not revision numbers: activelabel `datasets/store.py` writes the
  labels into `v<N>.json`, and CL keeps only a light history (`HISTORY_MAX`), so a revision number alone
  could not rebuild the labels later.
- **Who creates one:** the measure set on every draw or append (§2.9); **Split** on every run
  (activelabel numbering, leak report, inheritance); **every Train run**, foundation too, a hidden
  `train_snapshot` with no parts shown (decision 8 holds), taken **when the run is queued** so people can
  keep labelling during a long run; the **export dataset** action when its source is a live set. The
  model card still lists its support and check ids as CL does; the deviation is recorded.
- **Not versioned:** Import, curation checks, Review images and Annotate change the live store; their
  runs record output fingerprints so later blocks know when they are stale.
- The training snapshot and the model card store the **class map**. Renaming a class never touches labels
  (stable class ids, CL); merge and split are later flows that create a new snapshot.

### 2.9 Measure set (decision 23)

CL's project-level reference set ("kept to measure"; `data/importing/reference_split.py`,
`labeling/classes/reserve.py`, roles in `labeling/classes/constants.py`), frozen as dataset versions of
kind `measure_set` (measure set v1, v2, …). Membership is a role on the item, not a split.

- **Drawing.** Seeded, order-independent (rank by hash(seed, item id)), stratified when labels exist,
  whole groups of the group map (§2.10), **whole videos**. The user sets the share (decision 30); default **20 %** as CL
  `reserve.py`, floor 10 per class (CL `MEASURE_FLOOR`).
  - Labelled import: drawn from the labelled images as CL `teach_some` (10 examples per class teach, the
    rest measure, capped by the share).
  - Unlabelled project: drawn **at random from the active images before the first label** (decision
    23), so active-learning order cannot bias it. The Import report and the first opening of Annotate
    offer it; skipping it records the set as "not blind" when drawn later.
- **Growing.** Only by appending: **Add images** draws from images added since the last version with
  the same share and rules, making a new version. **Draw again** exists only while no image of the set is
  labelled. An image leaves the set only by delete for good (version marked incomplete).
- **Blind rule** (CL `labeling/classes/review.py`, `ml/embeddings/ranking.py`): measure images show no
  suggestion, are never pre-annotated, never batch-accepted and never in the active-learning pick. Predict
  in predictions-only mode may include them (that is the test).
- **Never trained on.** Foundation Train never uses a measure image as an example (CL: reference labels
  do not teach); traditional Split puts the set in its test part (§3.12).
- **Comparison.** A model version records the measure-set version it was measured on. Evaluate and the
  Versions table refuse to compare versions measured on different sets (`measure_set_mismatch`) and
  offer "Measure again on measure set v<N>". Compare keeps only images every compared model answered and
  drops images whose group touches any compared model's training data (CL `ml/measure/compare.py`,
  generalised from foundation examples to traditional train and val parts).
- **Home in the UI.** The project-wide Data screen owns it (draw, add, inspect;
  [screens/stage-data.md](screens/stage-data.md)); Annotate, Split, Train, Evaluate and Predict show a
  read-only chip that links there. Each action on it writes an action row.
- **Cost said up front.** The draw dialog says how many more images to label ("You will label about 300
  images that only measure").

### 2.10 Group map

One union-find over every known grouping, used by the measure-set draw, Split, the foundation internal
split, compare, the bootstrap and Duplicates' keep rule:

- the video (whole video; for train and val only, activelabel `video_gaps` may cut a long video into
  segments with safety gaps); exact SHA; dhash (computed at import, today's `item_groups`); DINOv2
  ViT-S/14 at cosine 0.95 for the current `extractor_fp`, when computed; optionally task, folder,
  cluster or CSV (activelabel `GROUP_MODES`).
- CL kernels receive this map instead of their embedding-only groups: CL has no notion of video, and
  frames of one scene a few seconds apart often stay below cosine 0.95. This deviation is forced by the
  product and is recorded in the module docstrings.
- Every dataset version and model card records its **group basis** ("video + dhash, no embeddings") and
  the largest group with its share (CL's giant-component check). When embedding groups are missing, Split
  **warns** (activelabel `no_curation`, `map_incomplete`) and records it; it does not refuse.

### 2.11 Fingerprints and `store_revision`

- The project keeps a monotonic **`store_revision`** and each item a revision; fingerprints are
  maintained incrementally, cached by (port, store_revision), never recomputed by scanning on read.
- Each `items` port has two fingerprints: **`membership_fp`** (sorted ids and item states) and
  **`content_fp`** (labels, marks). Each block declares which it reads: Quality, Duplicates and
  embeddings read membership and blob SHA only, so a new label does not make them stale; Split, Train and
  Evaluate read both.
- Slice 1 ships v1: fingerprint = hash(type@version, params hash, upstream run ids, `store_revision`).
  The two fingerprints arrive with the annotation tables in slice 2.

### 2.12 Actions: block runs without a node (decision 25)

A feature that is a button inside a block screen writes the same kind of record as a block run: inputs,
params, outputs, fingerprints, sizes. Stored in `block_runs` with `kind = action`, an `action` name and the
owning block (or none for project actions), listed in the owner's **Runs and files** with an "Action"
chip, and removable like any run's files (decision 12).

| Action | Lives in | Records |
|---|---|---|
| Class balance (a view) | Data Images, Review images, Split, Train | The report, cached by `content_fp`: re-opening without changes adds no row |
| Export dataset (COCO, YOLO, masks, class folders) | Split version row, Data selection bar, Annotate Jobs | The zip; freezes an `export` version when the source is live |
| Export model (ONNX opset 17 with a check run, TorchScript) | Train model card | The file and the check result; the ONNX is registered in `models` |
| Most useful first (active-learning pick) | Annotate Jobs and queue order | The ranked list, strategy, random share (kept, with a visible floor) and the pool fingerprint; never picks measure images |
| Measure set: draw, add images, draw again | Data (project action) | The new measure-set version |
| Keep the best of every group, ignore the rest | Duplicates, Review images | The groups, the kept images and the ignored ones |

## 3. Block catalogue

All blocks follow one contract (§9): a manifest (type, version, category, ports, params JSON
schema), a server **service** (validate, resolve inputs, build the activity spec, apply results), an
optional **worker** and optional **views**. Defaults, thresholds and flows are the source's unless
the block says otherwise.

**Reuse key.** **C&A** = copy and adapt, credited in the module docstring ("adapted from
github.com/karemdm/<repo> (Apache-2.0)"); **Vendor** = near-verbatim copy into `vendor/` (§9.4); **Size** =
estimated adaptation, S (days), M (one to two weeks), L (more). **Depend** (importing CL or
activelabel as packages) is not proposed: both are apps with JSON storage and their own servers,
which would bring a second store. **Deviations common to every block** (not repeated): JSON files
become SQLite rows (D2); the source job queue becomes an activity on our queue; vanilla-JS screens
become React screens keeping the source's layout and flow (D3).

### 3.1 Overview

| Block | Category | In → out | Queue | Time | Main reuse (repo: path) | How | Size | Slice |
|---|---|---|---|---|---|---|---|---|
| Import | Data | — → `items` | io | min | this repo `tasks/import*`; CL `projects/tasks.py`, `data/importing/`; activelabel `annotations/` | C&A | M | S1 |
| Select items | Data | `items`… → `items` or `dataset` (Freeze) | light | s | activelabel `images/filters.py`, `images/query.py` | C&A | S | S2 |
| Quality | Curation | `items` → `findings` | cpu | min | CL `ml/curation/health.py`; activelabel `curation/checks/quality.py` | C&A | S | S3 |
| Duplicates | Curation | `items` → `findings` | gpu/cpu | min | CL `data/groups.py`, `ml/curation/duplicates.py`, `ml/curation/leaks.py`; activelabel pHash and keep rank | C&A | M | S3 |
| Outliers | Curation | `items` → `findings` | gpu/cpu | min | CL `ml/embeddings/unknown.py`; activelabel HDBSCAN and kNN density, `curation/uniqueness/scores.py` | C&A | M | later |
| Label check | Curation | `items` (+`model`) → `findings` | gpu/cpu | min | CL `ml/curation/label_check.py`, `labeling/checks/`; activelabel `curation/label_check/` | C&A | M | later |
| Review images | Curation | `items` + `findings`… → `items` | human | human | CL exclusions, image_trash, projection, clusters, picks; activelabel keep rank and delete impact | C&A | L (UI) | S2 (manual), S3 (checks) |
| Annotate | Labeling | `items` (+`model`) → `items` | human (SAM service) | human | CL `labeling/` (boxes, shapes, checks, review_store), `ml/segmentation/sam*.py` | C&A | L (UI) | S2 |
| Predict | Inference | `items` + `model` → `predictions` (+ suggestions in pre-annotate mode) | gpu/cpu | min–h | this repo `workflow/` and `workers/run_workflow.py`; activelabel `preannotate/` options | keep + C&A | M | S1 (pre-annotate S2) |
| Split | Datasets | `items` → `dataset` | cpu | s–min | activelabel `datasets/` (splitter, groups, inherit, leaks, video_gaps, stale) | C&A | M | S4 |
| Train (foundation) | Models | `items` → `model` | gpu:N/cpu | min–h | CL `ml/catalog/`, `ml/core/runner.py`, `ml/workers/` | C&A + Vendor | L | S2 |
| Train (traditional) | Models | `dataset` → `model` | gpu:N/cpu | h | activelabel `training/` | C&A + Vendor | L | S4 |
| Evaluate | Models | `model`… (+ optional `dataset`) → `metrics` | gpu/cpu | min | CL `ml/measure/compare.py`, `by_group.py`; activelabel `training/workers/coco_metrics.py`, `metric_ci.py`, `curves.py` | C&A | M | S2 |

**Actions, not blocks** (decision 25, §2.12): class balance (activelabel `curation/checks/distributions.py`,
`curation/similarity/class_pairs.py`, C&A S, S3), export dataset (activelabel `exporting/`, CL
`data/export/split.py`, C&A S, S3), export model (CL `ml/versions/model_export.py`, activelabel
`training/workers/export_onnx.py`, `onnx_check.py`, C&A S, S4), the active-learning pick (CL
`ml/embeddings/ranking.py`, `ml/curation/picks.py`; activelabel `active_learning/` strategies later, C&A
M, S2). Any of them can become a block later by adding a folder (§9), if a real wiring need appears.

**Rule for new features:** a feature is a block only when it produces a dataset-level output another
block consumes, or it is a human step; otherwise it is an action inside a block screen.
### 3.2 Import

- **Purpose.** Images, videos and/or annotations into a task (§2.3).
- **Params.** Source (folder, upload); media; target task (new with name and `job_size` 50, or an
  existing task); annotation format (none, COCO, YOLO incl. pose, Pascal VOC, CVAT XML images and
  video, MOT, class folders, regression CSV); mode replace / merge / add with a backup; class
  mapping; video sampling (by time, default one frame per second, or every N-th frame) with the frame
  count in the plan; **example data** as a source (a small public dataset downloaded with consent, size
  and licence, as CL `data/examples.py`; decision 24).
- **Flow.** Today's preview and apply (`tasks/import_preview.py`, `import_apply.py`,
  `workers/import_data.py`, `import_scan.py`) plus activelabel staging and validation
  (`annotations/staging.py`, `importer.py`, `validation.py`). Exact duplicates by SHA (CL keeps the
  name as an alias); dhash groups at import (`media/similarity.py`) stay.
- **Deviation.** CL refuses a second import per project while one runs; we apply it per task, so
  two Import blocks on different tasks can run.
- **Reuse.** Keep this repo's import (S); C&A activelabel
  `annotations/{coco,yolo,xmlformats,videoformats,folders,regression,staging,importer}.py` and
  `importing/cvat_import.py` into `common/formats/` (M); C&A CL `projects/tasks.py` rules (S).

### 3.3 Select items

Picks a subset by task, job, state, class, annotation status (unknown, has suggestions, labelled,
marked complete), measure-set membership, finding, or a seeded random sample; sort and limit. It stays a
block (decision 25) because it composes saved, re-runnable subsets for experiments ("train on site A,
test on site B", learning curves). With **Freeze** on, its output is a `dataset` version of kind
`export` (S2), usable by Evaluate as an external test set. Measure images are kept by default and
downstream blocks apply the blind rule; "Leave out the measure set" is an option, off by default. Tags are
deferred (11 §5). Filters become keyset queries (03 §4). Reuse:
activelabel `images/filters.py`, `images/query.py` (C&A, S). Screen:
[screens/stage-select-items.md](screens/stage-select-items.md).

### 3.4 Quality

- **Checks.** CL `ml/curation/health.py`: readable, intact, size and aspect, brightness, contrast,
  Laplacian sharpness. activelabel `curation/checks/quality.py`: colourfulness, grayscale, blur
  relative to the project (< 10, or < 0.3 × median and < 150).
- **Params.** CL defaults `min_side` 64, `max_aspect` 4, `min_contrast` 0.02, `dark` 0.08, `bright`
  0.92, `min_sharpness` 25, plus the relative-blur switch. Thresholds apply **when read** (CL,
  activelabel `curation.json`): changing one re-flags without measuring and does not make the block
  stale. Tiles: unusable, odd, exposure, blurry.
- **Reuse.** C&A CL health (S) plus three activelabel metrics (S). cpu, NumPy and Pillow only.

### 3.5 Duplicates

- Exact by SHA; near-duplicates at cosine ≥ 0.95 on DINOv2 ViT-S/14 CLS at 224 px, connected
  components (CL `data/groups.py`), which join the group map (§2.10); a similar band 0.90 up to the
  threshold for review only (CL `duplicates.py`); optional pHash pairs at Hamming ≤ 6 with union-find and
  the **keep rank** (more reviewed objects, fewer problems, larger, sharper) that a person overrides
  (`kept_by_hand`, activelabel); leaks between the measure set and the rest, and between dataset versions
  (CL `leaks.py`).
- **Bulk action:** "Keep the best of every group, ignore the rest (N images)" with a preview, one action
  row and Undo; when a group mixes measure and other images, a measure image is kept.
- Embeddings come from the shared cache keyed by (SHA, extractor_fp) (§9.2); weights need consent.
- **Groups:** today's dhash groups stay (computed at import, cheap, good for frames); DINOv2 groups are
  added to the group map once computed (working proposal for the former Q11).
- **Reuse.** C&A CL (M); activelabel `images/similarity_index.py` and keep rank (S).

### 3.6 Outliers (later)

Images far from every example and import-batch drift (CL `ml/embeddings/unknown.py`); HDBSCAN noise
plus kNN-density outliers at 3 IQR, at most 10% (activelabel); uniqueness score (activelabel
`curation/uniqueness/scores.py`). Reuse: C&A, M. HDBSCAN is a new dependency to approve.

### 3.7 Label check (later)

- **Without a model.** Geometry: tiny, duplicate at IoU > 0.9, box inside box, self-intersection,
  islands (CL `labeling/checks/`); never blocks saving, each warning can be dismissed per object.
- **Classification and anomaly.** kNN vote plus ridge head with group k-fold and a
  confident-learning cut (CL `label_check.py`); already out-of-fold.
- **With a `model` input.** Detection, instance, keypoints: missing, spurious and wrong-class objects
  by IoU matching (activelabel `curation/label_check/objects.py`); classification mistakenness and
  hardness (`scores.py`). This check is in-sample when the model trained on the checked labels, so it
  waits for K-fold (activelabel `folds.py`); if offered earlier, its findings are tagged `in_sample`
  with a weaker tone, and a validity warning fires when the model's training snapshot intersects the
  checked items.
- Label-check findings never feed the auto-ignore rule.
- **Reuse.** C&A, M. Deviation: none beyond merging both repos' checks into one block.

### 3.8 Class balance (action)

Per-class counts, objects per image, box sizes, negatives and empties (activelabel `distributions.py`)
and class pairs that embeddings confuse (`class_pairs.py`); CL has no balance report. A read-only view
opened by a button in Data Images, Review images, Split and Train (decision 25), recorded as an action
row. Removes nothing. Reuse: C&A, S.

### 3.9 Review images (human block)

- **Actions.** Ignore with a reason (default), Move to trash, Delete for good (with the impact
  preview), keep one image of a group, the bulk keep-best of §3.5, Dismiss a finding (per image and
  check, reversible, kept across re-runs). CL's rule holds: nothing is removed automatically for good.
  The same action bar appears on each check's screen; Review images is where checks are combined and the
  only place with **Mark reviewed**.
- **Ports.** `items` plus any number of `findings` → `items` (active items left). In S2 it runs with no
  checks linked (manual review, exact duplicates from import groups).
- **View.** Tiles, grid and bar first; the similarity map (CL `projection.py`, `clusters.py`: PCA →
  k-means; UMAP and HDBSCAN only after dependency approval), named selections, diverse picks
  (`picks.py`) and text search (CL `ml/search/`, SigLIP 2) come later behind a "Map" tab.
- **Rule-based ignore (decision 17).** Optional `auto_ignore` lists finding kinds to ignore without
  review, restricted to {unusable, blurry, exact duplicate, near duplicate except the kept image of each
  group}; never outliers or label-check findings; never a measure image when a non-measure copy exists;
  never deletes for good; off by default; source `auto` with the rule and the findings run id; a per-class
  before/after preview.
- **Done** on **Mark reviewed** (§5.3). Reuse: CL backend C&A (M); React view mirrors CL (L).

### 3.10 Annotate (human block)

- **Tools.** Boxes, polygons with holes, masks; click-to-segment with SAM 2.1, MobileSAM or SAM-HQ
  through the resident SAM service (CL `ml/segmentation/sam.py`, `sam_cache.py`); masks from boxes.
  **SAM in detection projects** (decision 29): a click gives the SAM contour, turned into a box the user
  adjusts. Working proposal: "segment inside the visible area" (encode the zoomed crop) for small objects
  in large images.
- **Suggestions** from the optional `model` input or from a Predict block in pre-annotate mode, accepted,
  corrected or rejected (CL `labeling/boxes/accept.py`, `batch.py`, `review_store.py`); provenance on
  every label (§2.4). Suggestion levels are CL words; an uncalibrated model's suggestions are all
  Uncertain (batch accept of Likely hidden), and the score shows on hover and in the Info tab.
- **Measure set.** Blind rule (§2.9): measure images show a "Measure" chip, no suggestions, never batch
  accept; a card "Label the measure set first: 40 of 248 done" on the Jobs tab; queue filter "Measure
  set". They stay in their task and job.
- **Queue order.** Default **Random** (seeded; working proposal), plus Import order and **Most useful
  first** (the active-learning pick action, CL ranking with its random share). A **labelling target**
  ("Label 200 images") shows project-level progress next to the measure-set progress, and the Classes
  panel warns when a class is below the family's minimum.
- **Jobs.** Single-user v1 (decision 26): jobs list with progress and **Mark job done**; no assignee, no
  validation stage. **Done** on **Mark done** (or when every job is done, a param). The output fingerprint
  changes with every saved label; after Mark done the block stays done (§5.3).
- **Classes.** "Add a class" in the Classes panel (also in Project settings); keys 1–9 plus search.
- **Reuse.** CL `labeling/` backend C&A (M); SAM worker Vendor + C&A (S); the annotator UI is a React
  rewrite of CL's screens (L), the biggest new frontend piece; a spike with 4k images and 500 polygons
  comes before the drawing library is chosen.

### 3.11 Predict / pre-annotate

- **Purpose.** Run a model or a per-item inference graph (§4) over the items.
- **Model source.** A linked Train block ("current version of Train X") **or a project model** picked
  in Parameters with the model picker ([screens/model-picker.md](screens/model-picker.md)), so slice 1
  works without any Train block. Default "What runs" = the model, through the implicit graph; an item
  graph is chosen explicitly. When images are large, the "Small objects" starter (Slice → Detect →
  Stitch) is suggested.
- **Modes.** *Predictions only* or *pre-annotate* (writes suggestions). **One code path:** pre-annotate
  runs the same item graph in "write suggestions" mode; activelabel's TTA, WBF and tiles become item-graph
  starters later, never a second implementation. Pre-annotate skips measure images. Open-vocabulary
  prompts for OWLv2 and Grounding DINO (activelabel `training/workers/open_vocab.py`) come later.
- **Behaviour.** Pre-annotations are ignored by dataset versions until reviewed (activelabel); they are
  answered only in Annotate, and "Review in Annotate" offers to add the link to an Annotate block when
  none exists. Today's prediction runs, partial results, per-region report, exports and per-item resume
  stay.
- **Reuse.** Keep `tasks/predictions.py`, `workers/run_workflow.py` (S); C&A activelabel
  `preannotate/` options (S).

### 3.12 Split (traditional only)

- activelabel `datasets/` with one forced deviation: **the test part is the measure set** (decision 23).
  Test = measure set ∩ candidates; a group touching the measure set goes to test whole or is left out;
  train and val (default 70/20 of the rest, activelabel ratios renormalised) are drawn from the rest
  (K-fold 2–10 is deferred, 11 §5). There is no test % field and no "lock test" toggle; inheritance (`base_version`,
  `inherit.py`) keeps train and val stable across rounds. Refused with `split_no_measure_set` when the
  project has none.
- Unchanged from activelabel: deterministic seed; iterative multi-label stratification, rarest class
  first; groups from the group map (§2.10), video safety gaps for train/val (`video_gaps.py`); leak report
  by SHA, pHash and embeddings (`leaks.py`); staleness (`stale.py`); pre-annotations and ignored items
  left out; the group-coverage warning instead of a refusal.
- **Validity.** Feeds only traditional Train or the export dataset action.
- **Reuse.** C&A, M.

### 3.13 Train

Two block types behind **one palette tile "Train"** (panel consensus): the tile asks for the type when it
is dropped (decision 9: type first), and each type has static ports, so validation needs no
param-dependent rule. **Foundation is preselected** (decision 22: foundation first). The user then picks
the **task** (classification, detection, instance or semantic segmentation, anomaly for foundation,
keypoints for traditional) → **family** (network) → **kind** (traditional: transfer, finetune, scratch;
foundation CL approach: memory, matching, finetune with LoRA where offered, normal_only, derived).

- **`train_foundation`** (CL). Family manifests (`ml/catalog/families.py`,
  `ml/families/<id>/manifest.json`) and components (`components.py`): DINOv2/v3, SigLIP 2, PE, BioCLIP,
  TIPS backbones; SAM 2.x; OWLv2, RF-DETR, D-FINE, DEIMv2, Mask R-CNN; anomaly families. memory refits on
  every label with no split; matching is training-free; finetune makes CL's own internal grouped,
  stratified train/val split (`ml/core/split.py`, fed the group map), so the user never places a Split
  block. Measured on the project measure set. Resume from `last.pt`; restart when examples changed.
  Input: `items`. The brief start says plainly what the recommended approach does for the project's task
  and whether it runs on CPU.
- **`train_traditional`** (activelabel `training/`). Catalogue: torchvision detectors (Faster R-CNN,
  RetinaNet, SSDlite, FCOS), Ultralytics YOLO (gated, §10), DETR and RT-DETR, Mask R-CNN, Mask2Former,
  DeepLabV3, FCN, LR-ASPP, SegFormer, smp U-Net family, timm classifiers, keypoints, regression. Run
  config (`training/runs/config.py`): Single and Replicas first, grid and random later; optimiser,
  scheduler, EMA, AMP; imbalance options; augmentation presets; tiling. Resume from checkpoint. Input: a
  `dataset` with parts from Split. Materialised trainer folders go in the run's `input/` as hardlinks (or
  copies across volumes), built from the frozen split, never from the live store.
- **Both.** Every run queues a training snapshot (§2.8). Output `model`: version m<N> with card,
  fingerprints, snapshot, measure-set version, parent. The **first version becomes current**; later ones
  are candidates, made current by hand with CL's paired bootstrap verdict shown, never gating
  (`ml/measure/compare.py`). Type and family may change between runs of the project (decision 10): a
  traditional model is a second Train block on a Split, and lineage links the versions. CL
  `ml/learning/advice.py` shows a hint ("about 50 examples per class and memory stopped improving: try
  finetune or a traditional model"). The card shows "38 labels accepted in batch are not used". gpu:N or
  cpu with smaller defaults; minutes to hours.
- **Reuse.** activelabel `training/workers/*` (spec.json in, JSON lines out) Vendored (S each);
  its runner and config C&A (M). CL `ml/core/runner.py`, `protocol.py`, `resume.py`,
  `train_run.py`, `ml/workers/finetune.py`, `det_finetune.py`, `_lora.py`, `_checkpoint.py`,
  family workers, `ml/catalog/`, `ml/envs/devices.py` Vendor or C&A (L overall).

### 3.14 Evaluate

Measures one or more model versions on the **measure set** (always) and optionally on an external frozen
`dataset` (domain shift). Inputs: `model` links (or "every version of Train X"); the measure set is
implicit. Output `metrics`.

- **v1 (S2):** COCO mAP50 and mAP50-95 (checked against pycocotools), mask mAP, mIoU, Dice, accuracy,
  macro-F1, per-class precision and recall at the chosen threshold, confusion matrix, AP by object size;
  always `n` images, group count and a 95 % group-bootstrap interval; per-class floors with
  `not_enough_data` (CL `FLOOR_PER_CLASS`, 10 per class); per-task slices (CL `by_group.py`); the paired
  verdict between two versions (CL `compare.py`, McNemar as confirmation); a plain sentence ("finds about
  7 of 10 vehicles; 2 of 10 boxes it draws are wrong"); a gallery of the worst images that opens them in
  Annotate (blind rule kept).
- Refuses `measure_set_mismatch` (§2.9) and runs below the floor say "not enough data", never a bare mean.
- **Later:** `by_group` by import batch (S3); by tag, coverage and cross-fit (with the memory family's
  suggestion levels) and Evaluate on `predictions` and whole item graphs are deferred (11 §5).
- Screen: [screens/stage-evaluate.md](screens/stage-evaluate.md). Reuse: C&A, M.

### 3.15 Active-learning pick (action)

"Most useful first" in Annotate (decision 25): cold start farthest-first; with a model, margin
uncertainty mixed with diversity plus a visible random share (CL `ml/embeddings/ranking.py`, kept as the
anti-bias floor). Never picks measure images. activelabel `active_learning/` strategies (classification
entropy, margin, least confidence; detection object entropy, box confidence, count disagreement;
segmentation pixel confidence; k-center among the 3×N most uncertain), round records (CL
`learning/rounds.py`) and the stop signal (`nothing_new.py`) come later.

### 3.16 Export dataset (action)

COCO, YOLO, masks or class folders as a zip, from a split version or a live set (frozen first, §2.8);
optional CSV manifest; writes empty-label files only for images marked `complete`. Reuse: activelabel
`exporting/` (C&A, S).

### 3.17 Export model (action)

ONNX opset 17 with a check run, or TorchScript (CL `ml/versions/model_export.py`, activelabel
`training/workers/export_onnx.py`, `onnx_check.py`; C&A, S). The ONNX is registered in `models` so a
Predict block can pick it.

### 3.18 Validity rules (checked on save and on run)

| Rule | Code |
|---|---|
| No cycles (dotted "current model" links are excluded from the topological sort and allowed only from `model` producers) | `pipeline_cycle` |
| A port links only to the same kind; `items` inputs accept several links, others one | `port_kind_mismatch`, `port_single_link` |
| Split needs a measure set | `split_no_measure_set` (on run) |
| Split input must contain labelled or marked images of the chosen task | `split_no_labels` (on run) |
| Evaluate needs a measure set with enough labelled images | `evaluate_no_measure_set` ("Set aside images to measure first") |
| Evaluate compares only versions measured on the same measure set | `measure_set_mismatch` |
| Split groups lack embedding groups | `split_groups_incomplete` (warning, recorded) |
| Label check with a model whose snapshot holds the checked items | `label_check_in_sample` (warning) |
| Predict needs a model (link or picked) or a graph with pinned models | `predict_no_model` |
| Predict's model classes must match a project class | `predict_no_class_match` (on run) |
| Predict runs on at most 10,000 items | `predict_too_many_items` (on run) |
| Predict's item graph needs an Output block | `prediction_no_output` (on run, existing code) |
| Ultralytics family needs an accepted licence | `licence_required` (on run) |
| A foundation family needs weights consent | `weights_consent_required` (on run, CL; shown before Run in the plan preview) |

Run refusals (`input_not_ready`, `block_run_active`, `pipeline_run_active`) and every other code are
listed once in [13-slice1-contracts.md](13-slice1-contracts.md) §7.2. As in the editor today, an invalid
**save** is refused. A draft may be invalid, and it shows its
issues on the canvas. The former `train_needs_split` and `foundation_no_split` codes disappear: the two
Train types have static ports.

### 3.19 An example canvas (illustration only; never offered as a starting canvas)

```mermaid
flowchart LR
  I1[Import: site A] --> Q[Quality]
  I2[Import: site B] --> Q
  I1 --> D[Duplicates]
  I2 --> D
  Q --> R[Review images]
  D --> R
  R --> A[Annotate]
  A --> TF[Train: foundation / detection / OWLv2 / matching]
  TF -. model .-> A
  A --> S[Split: train/val, test = measure set]
  S --> TT[Train: traditional / detection / RT-DETR]
  TT --> E[Evaluate on the measure set]
  TF --> E
  TT --> P[Predict]
```

The dotted link is a `model` input that feeds suggestions to Annotate. It is not a cycle, because
Annotate reads "the current version of block TF" at run time (§5.5). The measure set is not drawn: it is
a project resource every block reads.

## 4. Where the per-item inference graph goes

Today's engine (Detect, Classify, Slice/Stitch, Crop, Condition, filters, NMS, segmentation,
zero-shot, SAM refine) is an item-level DAG with item-level ports.

| Option | What it means | For | Against |
|---|---|---|---|
| **A. Sub-graph inside Predict** | The Predict block holds a reference to an item graph, and "Edit graph" opens today's editor | Keeps the whole engine, editor, validation, drafts and sample test unchanged. The project canvas stays readable and dataset-level. The port kinds never mix | Two editors to learn, though they share one React Flow layer (§9.3) |
| B. Flatten onto the canvas | Item-level blocks sit next to Train and Split | One canvas | It mixes two granularities (per item vs per dataset) and two type systems; graphs get large; the runner must split the canvas into per-item and per-dataset regions; staleness and caching rules collide |
| C. Graph library | Item graphs are a project resource (today's `workflow_versions`), and any Predict block picks one by name and version | Several Predict blocks share one graph; versions stay | One more list to manage |

**Recommendation: A with C's storage.**
- An item graph is a versioned project resource (today's `workflow_versions` table, which keeps its name).
- A Predict block references one, and "Edit graph" opens it in place.
- A Predict block with only a `model` input and no graph gets an implicit graph:
  Input → Detect or Classify → Output, built from the model's task.

Grounded models (zero-shot, SAM refine) stay item blocks inside the graph.

- **Model source.** A Predict block runs either a model picked in Parameters (any registered project
  model, including an imported or exported ONNX) or the current version of a linked Train block (§3.11).
  The implicit graph is read-only; "Edit as graph" copies it into a new item graph.
- **Pre-annotate is the same graph** in "write suggestions" mode; there is no second inference path.
- In the pt UI the item graph is called "Passos da predição" ("Prediction steps"), see
  [12-ui-conventions.md](12-ui-conventions.md).

## 5. Execution

### 5.1 Run controls (decision 11)

**Run block** (this block on its current inputs; refused with `input_not_ready` when an input never
ran), **Run from here** (this block, then every stale block downstream in topological order), **Run
pipeline** (every stale block), and **Cancel** (a block run or the whole pipeline run). Run and Open
save a valid draft as a new canvas version first; an invalid draft cannot run and shows its issues.

**Plan preview.** Before a pipeline or "from here" run, a dialog lists every block that will run, each
ticked (untick to skip, which also skips its downstream), with GPU blocks, human waits, weights downloads
and licence prompts flagged and a rough time where the family has one. "Run block" skips the dialog.

### 5.2 Staleness and caching

- Each block run stores its fingerprints (§2.11): v1 = hash(type@version, params hash, upstream run
  ids, `store_revision`); later `membership_fp` and `content_fp` per output. **Up to date** when the
  current fingerprint equals the last successful run's; **stale** otherwise (new items or labels,
  changed params, upstream re-run). "Run pipeline" skips up-to-date blocks, reusing cached outputs.
- Read-time thresholds (Quality, Duplicates bands) are outside the params hash, so changing them never
  invalidates (CL).
- Labels change `content_fp`; annotating ten images makes Split and Train downstream stale, and the
  canvas shows it. A `model` link bound to "current version of block X" fingerprints the version id,
  so making another version current makes its consumers stale.
- **Snapshot at queue time.** A run's inputs are resolved and frozen when it is queued (Train freezes
  its training snapshot then, §2.8), so labels saved while it waits do not leak in.

### 5.3 Human blocks

Review images and Annotate have no worker.

- **States.** Running one **opens** it: *waiting for people* (`waiting_user`), with a person badge and
  the remaining count. **Mark done** / **Mark reviewed** (or Annotate's done rule) sets it *done*.
- **Done stays done.** Run pipeline never reopens a done human block. New labels saved later (Annotate is
  always editable) change its output fingerprint and mark the **downstream** stale, not the block.
  **Reopen** is an explicit button on the block screen.
- **No queue slot.** A waiting human block holds no activity, queue slot or lock; it is a block-run row
  in `waiting_user`. Its downstream waits (`waiting_deps`) while independent branches go on.

### 5.4 Mapping onto the activity queue: the release model

```mermaid
sequenceDiagram
  participant UI
  participant API as orchestration (server)
  participant Q as activity queue
  participant W as worker (blocks/<id>/worker.py)
  UI->>API: POST /projects/{pid}/pipeline/runs (scope block, from, all or selected)
  API->>API: plan stale blocks, create block_runs (queued or waiting_deps)
  API->>Q: submit an activity only for blocks whose upstream runs are all done
  Q->>W: spec.json (inputs as frozen refs, params, run folder)
  W-->>Q: JSON lines (progress, epoch, result, done)
  Q-->>API: result → write queue (findings, versions, suggestions)
  API->>API: on done, release downstream runs whose upstreams are all done
  API-->>UI: SSE block_run.updated
```

- **Multi-dependency.** `Activity.after` holds one id and stays unchanged. The orchestrator holds
  `waiting_deps` block runs itself and submits each one only when **all** its upstream block runs are
  done (a release model), so `activities/` needs no change. A restart re-derives waiting runs from
  `block_runs`.
- **Kinds.** Slice 1 reuses today's `data.import` and `workflow.run` kinds and their finalisers; the end
  of an activity reaches the orchestrator through a decorated event sink plus a reconcile at start
  ([13-slice1-contracts.md](13-slice1-contracts.md) §4). From slice 2 each new block registers its kinds
  in the existing `KindRegistry`, e.g. `block.quality` (cpu), `block.train_foundation` and `block.train_traditional`
  (`ActivityNeeds.COMPUTE`, gpu:N when present). Weights downloads are separate `net` activities placed
  first (CL consent).
- **Concurrency.** Independent branches queue in parallel within queue limits. Two runs of one block
  never overlap: refused with `block_run_active`, or held after it inside "Run pipeline".
- **Cancel** uses the cancel file and process-tree kill; a pipeline cancel cancels its waiting and
  running block runs. **Resume** keeps per-kind levels shown in the UI (Train `exact` or `epoch` per
  family, Predict per item, Import no).
- **Failures.** A failed block stops its downstream in that run; other branches finish; the block shows
  the error and Retry; the pipeline run ends *partly failed*.

### 5.5 Retraining (decision 10): re-run, not a canvas cycle

| Option | For | Against |
|---|---|---|
| **A. Re-run the same path with more data** (chosen) | DAG stays acyclic, so planning, staleness and validation stay simple; each Train run is a new version with lineage, as every CL learn makes m<N+1> | The loop is not drawn |
| B. A loop block or back edge | Shows the cycle | Needs loop semantics (stop rule, iteration state); ambiguous staleness; neither source repo has it |

- Annotate and Predict take a `model` link resolving to "current version of block X", drawn dotted; it
  is not a DAG cycle. Each run records the version it resolved ("current model" is pinned per run).
- **A round** is "Most useful first" in Annotate (the active-learning pick action) → label → Mark done →
  Run from here on Train → Evaluate → make the better version current; the next round uses it.
- **Auto-learn** (CL `ml/learning/auto_learn.py`) is a foundation Train param, off by default: after N
  new examples it queues the block's run; it never changes labels nor makes a version current.
- **Switching to traditional:** add Split and a traditional Train on the same Annotate output; the
  measure set keeps test fixed and Split inheritance keeps train and val stable; the advice hint says
  when.
- **Warm start** from a previous version's weights is a gap in both repos: a later Train option.

## 6. Storage

### 6.1 On disk

```text
<workspace>/
  blobs/ab/cd/<sha256>                 originals, thumbnails, masks (shared, content-addressed; today)
  cache/embeddings/<extractor_fp>/...  CL embeddings cache, disposable
  cache/weights/...                    foundation weights (CL weights.py, consent)
  projects/<pid>/
    runs/<block_id>/<run_id>/
      input/                           input.json (resolved inputs: refs + fingerprints), materialised
                                       trainer folders (S4) (kept)
      output/                          manifest.json, model weights, export zips, reports (kept)
      tmp/                             checkpoints, worker scratch, intermediate files (removable)
  activities/<activity_id>/            activity folder (cancel file, logs, Predict results) as today
```

Activity folders stay where the runner puts them (`activities/` is unchanged); a run's `artifacts` rows
point at them. In slice 1 no file moves: Import has no output files (its output is task rows), Predict's
output is its activity's `results/` folder ([13-slice1-contracts.md](13-slice1-contracts.md) §3).

Inputs are references, so small: the manifest plus frozen id lists for a reproducible re-run.
Outputs hold the heavy, non-rebuildable files. Tmp holds the rest; a Train run's `last.pt` stays in
`tmp/` while the run is resumable, and the final weights move to `output/` on success.

### 6.2 In SQLite (new tables, Alembic from revision 0009)

Columns, owners and migration order are in [13-slice1-contracts.md](13-slice1-contracts.md) §2.

| Table | Holds | Slice |
|---|---|---|
| `pipeline_versions` | canvas documents (JSON, hash, number); one pipeline per project, so no `pipelines` table | S1 |
| `projects` (new columns) | `description`, `annotation_types`, `store_revision`, `deleted_at` | S1 |
| `project_models` | which workspace models a project uses | S1 |
| `pipeline_runs` | one run of Run pipeline / from here / block, its scope and plan | S1 |
| `block_runs` | one row per block execution or action (`kind = block` or `action`, nullable `block_id`), state, fingerprints, resolved inputs, sizes | S1 |
| `artifacts` | files of a run (role input, output or tmp; path; bytes) | S1 |
| `item_states` | active or ignored, reason, source, rule (§2.5) | S2 |
| `findings` | check results per item, dismissals | S2 |
| `dataset_versions`, `dataset_members`, `label_snapshots` | every frozen set: measure set, split, training snapshot, export (§2.8) | S2 (measure set, training snapshot, export), S4 (split) |
| `models` (new columns) | source, status (current or candidate), parent, card, training snapshot, measure-set version | S2 |
| `regions`, `labels`, `suggestions` | annotation tables (03 §3.1), plus `marks` (`complete`, `absent`) | S2 |
| `workflow_versions` | item graphs (kept with its name; "item graph" is only a UI and domain word) | today |

### 6.3 Remove buttons and policy (decision 12)

Words follow the removal ladder in [12-ui-conventions.md](12-ui-conventions.md) §1.4.

- **Clear temporary files** ("Limpar arquivos temporários"), per run and per block; always allowed
  except while a run is active; on a resumable run it warns "resume will no longer be possible".
- **Delete output files** and **Delete input files**, per run, under *Advanced*; they ask first, listing
  dependents (model versions used by Predict, dataset versions used by Train). The run row stays with
  `output_removed`, consumers turn stale, lineage keeps the fingerprints. The current model version
  cannot be removed until another version is made current.
- **Automatic tmp cleanup** after a successful run: a setting, off by default, run only when the queue is
  idle (CL `ml/core/auto_clear.py`).
- **Clear cache** (embeddings, unused weights) is workspace-level, as CL `ml/core/caches.py` and
  `cleanup.py`.
- Every run shows input, output and tmp sizes; the project shows the total.

### 6.4 Project deletion

Always removes `projects/<pid>/` (every run's input, output and tmp), its SQLite rows (cascade), and the
blobs and embeddings no other project uses (CL `purge.free_store`). CL's two steps: deleting moves the
project to the **trash**; the purge runs when the trash is emptied (`ml/core/project_trash.py`); the
confirmation states the size (working proposal for the former Q8).

## 7. UX

The screen specs hold the detail; this section only fixes what they share. Words, density, components
and routes are in [12-ui-conventions.md](12-ui-conventions.md).

| Screen | Spec |
|---|---|
| Home (projects, trash, storage, settings) | [screens/home.md](screens/home.md) |
| First-run cards and the empty canvas | [screens/first-run.md](screens/first-run.md) |
| Project canvas | [screens/project-canvas.md](screens/project-canvas.md) |
| Data (images, tasks, jobs, classes, measure set) | [screens/stage-data.md](screens/stage-data.md) |
| Select items | [screens/stage-select-items.md](screens/stage-select-items.md) |
| Quality, Duplicates, Review images | [screens/stage-curation.md](screens/stage-curation.md) |
| Annotate | [screens/stage-annotate.md](screens/stage-annotate.md) |
| Split | [screens/stage-split.md](screens/stage-split.md) |
| Train and model versions | [screens/stage-train.md](screens/stage-train.md) |
| Evaluate | [screens/stage-evaluate.md](screens/stage-evaluate.md) |
| Predict and prediction steps | [screens/stage-predict.md](screens/stage-predict.md) |
| Project settings | [screens/project-settings.md](screens/project-settings.md) |

Shared rules:

- **Empty canvas with guidance** (decision 24): first-run cards ("Import images", "Try example data",
  "Import a model to predict") and a hint "Start with Import"; never a template.
- **Next chips:** a free output port offers **one** suggested follow-up plus **More…** with the valid
  ones of §3.18. Suggestions, never a fixed path.
- **Block screens** are where params are edited fully; saving there saves a new canvas version. The
  canvas right panel shows a summary (state, key count, last run, a few params) with **Open**.
- **States** are always an icon plus a word, never colour alone.
- **Small functions are buttons** on block screens (decision 25), recorded as action rows.
- **Responsive:** desktop (≥ 1024 px) full canvas; tablet with palette and panel as drawers, annotator
  usable by touch; phone (≤ 639 px) a read-only block list with states, run controls, results and the
  review grid, no annotation or graph editing.
- Screen specs are written and checked by the designer before coding (design-first rule).

## 8. Migration from today's code

| Today | Fate |
|---|---|
| `workflow/` engine, blocks, validation, hashing, migrations | **Kept**. It moves to `inference_graph/` (§9.6) and becomes the inside of Predict. Hashing and planning ideas are reused by `pipeline/` |
| `workflow_versions` table | **Kept with its name**; existing item graphs keep working |
| Workflow editor (`frontend/src/workflow/`) | **Reshaped**. The React Flow layer, inspector form, draft, history and tidy move to `frontend/src/graph/`, shared by the project canvas and the item-graph editor |
| Workflow test on a sample (#161) | **Kept** inside the item-graph editor |
| Predict page and run detail, prediction tables, exports | **Reshaped** into the Predict block's screen. `/deploy/predict` redirects (route map in 12) |
| Data pages (tasks list, import wizard, task detail with jobs) | **Reshaped**: import becomes the Import block's screen; tasks, jobs and the measure set live on the Data screen |
| Template catalog backend (#142: blank, detect, smallObjects) | **Kept as item-graph starters** only, in the Predict prediction-steps empty state. Never a project pipeline |
| Wizard template step, editor empty-state template dialog, [screens/workflow-templates.md](screens/workflow-templates.md) | **Retired** (the spec is marked superseded) |
| Placeholder pages (overview, data quality, item and video detail, label, train, results, models, deploy export, settings) | **Retired** as stage pages. Their content returns as block screens; settings split into Home settings and Project settings |
| Stage sidebar (D9) | **Reshaped**: Canvas (default), Data, Models (from S2), Activity, Project settings |
| Activity queue, kinds, workers protocol | **Kept**. New kinds per block; `activities/` unchanged (§5.4) |
| Existing projects | **Lazy conversion**: on first open a project with no canvas gets one generated from its data (Import for its tasks, Predict for its item graphs), saved as canvas v1 |

## 9. Code layout (decision 15)

### 9.1 Principles

- **One block, one directory.** A block owns everything specific to it: manifest, params, service,
  worker, routes and its frontend.
- **Shared code lives in `common/`.** Only `common/` holds shared code. Two blocks never import
  each other.
- **One store package.** `project_data/` holds everything every block reads and writes. Blocks never
  touch tables directly.
- **Role by file name.** A file's role is fixed by its name, so a rule test can check layers per
  file.
- **Rule of two.** A `common/` subpackage is created on the second use, never ahead of need. When a
  second block needs code from another block, the shared part moves to `common/` (or `workerlib/`) in
  the same PR.
- **Worker-side shared code is `workerlib/`**, not `common/ml/`, so every `common/` package is pure and
  the purity rule has no exception.
- **Lazy moves.** New code goes into new folders; an existing module moves only in the PR that needs it
  moved ([11-delivery-plan.md](11-delivery-plan.md) §1). The trees below are the end state.

### 9.2 Backend tree

```text
src/vision_workflow_builder/
  core/              config, paths, errors, atomic, logging, devices            (today)
  storage/           SQLAlchemy tables, write queue, migrations, blobs           (today + new tables)
  activities/        queue, scheduler, kinds registry, launcher                  (today)
  common/            shared, small, no business rules
    imageio/         decode, orientation, thumbnails, frames  (from media/, workers/oriented_image.py)
    similarity/      dhash, pHash, union-find groups          (media/similarity.py + activelabel)
    embeddings/      cache keyed by (sha, extractor_fp), extractor registry (CL)
    formats/         COCO, YOLO, VOC, CVAT, MOT readers and writers (activelabel annotations/, exporting/)
    geometry/        boxes, polygons, RLE                      (workflow/geometry.py, masks.py)
    grouping/        stratified, grouped splitting core        (activelabel datasets/splitter, CL core/split)
    fingerprints/    canonical hashes, Merkle keys             (workflow/hashing.py)
    licences/        licence gate and weights consent          (activelabel licences.py, CL weights.py)
  workerlib/         worker-side shared (impure): emit protocol, model runtime, ONNX sessions, checkpoints
  project_data/      projects, classes, tasks, jobs, items, item states, annotations,
                     findings, dataset versions, model versions (the one store API)
  pipeline/          PURE: document, port kinds, block contract, validation, planning, staleness
  inference_graph/   PURE engine (today's workflow/), blocks/<id>/ for item-level blocks
  orchestration/     pipeline runs, block run -> activity, event sink, run_files (run folders,
                     input/output/tmp, sizes, remove, purge: impure, so not in common/)
  blocks/
    _registry.py     discovers blocks/<id>/manifest.py (adding a block = adding a folder)
    import_data/  select_items/  quality/  duplicates/  outliers/  label_check/
    review/  annotate/  predict/  split/  train_foundation/  train_traditional/  evaluate/
  actions/           class_balance, al_pick, export_dataset, export_model, keep_best (action rows, §2.12)
  vendor/
    continuous_learning/   near-verbatim copies (e.g. ml/workers/_lora.py, family workers)
    activelabel/           near-verbatim copies (e.g. training/workers/*)
    sources.toml           upstream repo, path, commit, licence per vendored file
  workers/           entry points only: run_block.py (dispatch to blocks/<id>/worker.py),
                     run_item_graph.py (today's run_workflow.py)
  web/               FastAPI app, mounts blocks/<id>/routes.py through the registry
  cli/
```

**One block folder:**

```text
blocks/train_traditional/
  manifest.py      type id, version, category, ports, activity kinds (pure)
  params.py        pydantic params schema; JSON schema for the inspector (pure)
  validation.py    block-specific rules of §3.18 (pure)
  service.py       server side: resolve inputs, build spec.json, apply results via project_data
  worker.py        worker side: reads spec.json, emits JSON lines (may import torch)
  routes.py        optional extra endpoints (e.g. make current, model card)
```

Model-version code shared by both Train types lives in `project_data/models/` and `common/`.

### 9.3 Frontend tree

The frontend tree, shared components and layering are in [12-ui-conventions.md](12-ui-conventions.md) §4,
which corrects the earlier tree here (the block screen frame sat in `canvas/` and created a cycle):

```text
common/  <-  graph/ , pipeline/  <-  canvas/ , stage/  <-  blocks/_registry.ts (+ blocks/<id>)  <-  app/routes
```

### 9.4 Tests and vendored code

- **Python tests** mirror src: `tests/vision_workflow_builder/blocks/train_traditional/test_service.py`.
  Frontend tests mirror `frontend/src` under `frontend/tests/`, as today. The no-duplicates rule
  holds: shared behaviour is tested once, in `common/`.
- **Adapted code** (C&A) lives in the block or `common/` module. Its docstring says "adapted from
  github.com/karemdm/<repo> (Apache-2.0): <path>".
- **Vendored code** keeps the upstream file layout under `vendor/<repo>/`, a header with repo, path
  and commit, and a row in `vendor/sources.toml`.
  - Only `worker.py` files and `workerlib/` may import `vendor/`.
  - A rule test checks that every vendored file has a sources row.
  - Vendored files are excluded from the size rules, but not from lint or licence audit.

### 9.5 Layer rules (rule test extends `tests/rules/test_layers.py`)

```mermaid
flowchart BT
  core --> storage --> activities --> project_data --> orchestration --> blocks_srv[blocks/*/service.py, routes.py] --> web --> cli
  common_pure[common/* pure] --> project_data
  pipeline_pure[pipeline/ pure] --> orchestration
  ig[inference_graph/ pure] --> blocks_srv
  blocks_pure[blocks/*/manifest.py, params.py, validation.py] --> pipeline_pure
  vendor --> workerlib --> workers_side[blocks/*/worker.py, workers/]
  common_pure --> workers_side
  ig --> workers_side
```

An arrow means "may be imported by".

- **Pure packages:** `pipeline/`, `inference_graph/` and `common/`. They import
  only the standard library, pydantic, numpy and Pillow, and themselves. Never storage, web or heavy
  ML.
- **Block manifest, params and validation files** import only `pipeline/` and `common/` (pure).
- **Service and routes files** may import `project_data/`, `orchestration/`, `activities/`,
  `common/`, and their own block's pure files. They never import another block.
- **`worker.py`** may import pure packages, `workerlib/`, `vendor/` and heavy ML. It never imports
  storage, `project_data/`, orchestration or web (07-block-execution, generalised).
- **`web/`** imports blocks only through `blocks/_registry.py`.
- **Frontend.** See [12-ui-conventions.md](12-ui-conventions.md) §4.

### 9.6 Mapping today's modules

| Today | New home |
|---|---|
| `workflow/` (engine) and `workflow/blocks/*.py` | `inference_graph/` and `inference_graph/blocks/<id>/spec.py` |
| `workers/blocks/detect.py`, `classify.py`, `classifier.py` | `inference_graph/blocks/detect/worker.py`, `classify/worker.py` |
| `workers/blocks/model_runtime.py`, `onnx_sessions.py`, `yolo.py` | `workerlib/` |
| `workers/run_workflow.py`, `results_index.py`, `report_export.py` | `workers/run_item_graph.py`, `blocks/predict/` |
| `tasks/importing.py`, `import_preview.py`, `import_apply.py`, `workers/import_data.py`, `import_scan.py` | `blocks/import_data/` |
| `tasks/service.py`, `jobs.py`, `splitting.py`, `transitions.py`, `views.py`, `item_images.py` | `project_data/tasks/` |
| `tasks/predictions.py`, `prediction_results.py`, `prediction_export.py`, `workflow_runs.py` | `blocks/predict/` |
| `tasks/workflow_tests.py` | `inference_graph/` (sample test service) |
| `media/` | `common/imageio/`, `common/similarity/` |
| `models/` | `project_data/models/` + `workerlib/onnx_header.py` |
| `projects/` (service, catalog, validation) | `project_data/projects/`. `workflow_versions.py` goes to `orchestration/item_graphs.py` |
| `workflow/templates/` | `inference_graph/starters/` |
| `frontend/src/workflow/` | `frontend/src/graph/` + `frontend/src/inference-graph/` |
| `frontend/src/data/` | `frontend/src/blocks/import_data/` + `common/` pieces |
| `frontend/src/predict/` | `frontend/src/blocks/predict/` |
| `frontend/src/projects/` | `frontend/src/home/` |

The moves are mechanical, with no behaviour change, and each happens in the PR that first needs the
module in its new home (lazy moves), so open branches are not broken by a big rename and no code is
duplicated in the meantime. `projects/` and `tasks/` may stay in place until annotations need
`project_data/`.

## 10. Licences

- **Ultralytics YOLO (AGPL-3.0).**
  - **Training.** The traditional catalogue lists it. Training, and installing its package, needs
    the explicit acceptance of activelabel `training/environment/licences.py`: licence id, name and
    date, stored in workspace settings. This matches D12, where copyleft is opt-in.
  - CL refuses copyleft families outright (`REFUSED_LICENCE_KINDS`). We follow activelabel's gate
    because YOLO is wanted among the traditional models (decision 20). Until the legal check of
    decision 20 is done, the family stays off and out of releases.
  - **Inference.** The ONNX path in `workerlib/yolo.py` (numpy only) does not import Ultralytics.
    However, weights produced by Ultralytics carry its licence terms. The model card shows the
    licence of the family that produced it.
- **Foundation weights** download only with consent, as in CL `ml/catalog/weights.py`:
  - pinned revision, SHA-256 and size;
  - refused before queueing with `weights_consent_required`, which carries the size and licence;
  - `research_only` families ask to accept their terms, and the UI says "non-commercial".
- **Extra dependencies.** HDBSCAN, smp, timm and others need approval before they are added.
  `pip-licenses` runs in CI as today.

## 11. Delivery plan

The M0–M10 milestones that stood here are replaced by the slices S1–S5 in
[11-delivery-plan.md](11-delivery-plan.md): slice 1 is the canvas running today's Import and Predict
(decision 22), slice 2 the CL foundation loop, then curation depth, traditional models, and depth on
request. Slice 1 is broken into small ordered backend and frontend PRs there, with the deferred list.

## 12. Open questions

### 12.1 Answered

The thirteen questions first asked here are settled; the text below is the answer, not the question.

| # | Topic | Answer | Status |
|---|---|---|---|
| Q1 | Curation removal | Manual review by default plus an optional rule that only ignores, restricted as in §3.9 | Decision 17 |
| Q2 | Which runs freeze a dataset version | Every Train run (training snapshot), Split, the measure set, and an export (§2.8) | Working proposal, open to review |
| Q3 | Pipelines per project | One canvas per project, with parallel paths | Decision 18 |
| Q4 | Retraining | Re-run with more data; dotted "current model" links (§5.5) | Decision 19 |
| Q5 | Per-item inference graph | Stays inside Predict as versioned item graphs (§4) | Decision 19 |
| Q6 | Import into an existing task | Any task, new items in new jobs at its end; default "new task" | Working proposal, open to review |
| Q7 | Human blocks in Run pipeline | Only their downstream waits; done stays done; Reopen is explicit (§5.3) | Working proposal, open to review |
| Q8 | Project deletion | Trash first, purge on empty, size shown | Decision 21 |
| Q9 | Versions only from accepted jobs | Optional, off by default; human, corrected or confirmed labels count, unreviewed suggestions never | Working proposal, open to review |
| Q10 | #142 starters | Only as item-graph starters inside Predict | Working proposal, open to review |
| Q11 | dhash and DINOv2 groups | Keep dhash at import; DINOv2 groups join the group map once computed (§2.10) | Working proposal, open to review |
| Q12 | Ultralytics YOLO | Behind the licence acceptance; off until the legal check | Decision 20 |
| Q13 | Curation as one or several blocks | Several small blocks feeding one Review images | Working proposal, open to review |

Panel findings settled without a new decision (working proposals, open to review): Train as two block
types behind one tile, default foundation (§3.13); the measure set's home on the Data screen, read-only
chips elsewhere, blind labelling (§2.9); a random annotation queue by default with a labelling target
(§3.10); the first model version becomes current (§3.13); Split warns, does not refuse, when embedding
groups are missing (§2.10); measure share set by the user, default 20 % as in CL (§2.9, decision 30); Run and Open save a valid draft
first (§5.1); lazy moves instead of a rename milestone (§9.1).

### 12.2 Still open

- **Open question: which public example dataset** backs "Try example data" (decision 33)? Its licence,
  attribution, size and task coverage are checked before it is offered.
- **Open question: Ultralytics legal check** (decision 20) is still pending; until then the family stays
  off.
