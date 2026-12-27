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
2. **Home screen** creates a project and lists the existing ones; the architect checks what else
   it needs.
3. **A project is a canvas of blocks** the user drags and links. Blocks are **tasks**.
4. **Import** brings images and/or annotations and splits them into **tasks and jobs** as in the
   earlier projects (a job is 50 images or 50 frames, assignee optional). A project holds several
   tasks; the user imports many times.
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
    common directory; the architect defines the layout (§9).

16. **The canvas only composes the order of the stages** (drag and link). **Each stage opens its own
    full screen with its data**, results and actions (curation, annotation, split, training,
    prediction, ...). The screen per stage is the main place to work; the canvas is the map.
17. **Curation removal: both.** Manual review by default (CL), plus an optional rule that may only
    exclude (reversible), never delete for good.
18. **One canvas per project, with branches** for experiments.
19. **Retraining and the per-item inference graph: the architect decides.** Adopted: retraining
    re-runs the Train stage (no loop on the canvas); the per-item inference graph lives in the
    Predict stage's own screen (today's editor), as recommended in §4 and §5.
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

## 1. Summary

**Today.** A project has one **per-item inference graph** (Input → Detect → filters → Crop →
Classify → Output) edited in the workflow editor (`frontend/src/workflow/`) and run over items from
the Predict page or on one item with "Test on a sample". Data (tasks, jobs, import) has its own
pages; curation, annotation, splits and training are placeholders with no backend for annotations,
dataset versions or training; the New project wizard asks for a template (#142) that fixes the graph.

**Target.** A project is a **pipeline canvas** of **task blocks** working on whole datasets — Data
(Import, Select items, Export dataset), Curation (Quality, Duplicates, Outliers, Label check, Class
balance, Review), Labelling (Annotate), Inference (Predict / Pre-annotate), Datasets (Split), Models
(Train, Evaluate, Export model), Learning (Active-learning select). The user drags blocks from a
palette, links them, and runs one block, a block and its downstream, or the whole pipeline.

**What changes:**

| Today | Target |
|---|---|
| The workflow is the per-item inference graph | The pipeline is the project. The per-item graph becomes the **inside of a Predict block** (§4) |
| Template step fixes the graph | No templates. A new project opens on an empty canvas with a "Start with Import" hint |
| Data, Predict and placeholder pages in a stage sidebar | Views opened **from a block**: tasks and jobs from Import, the review grid from Review, the annotator from Annotate, results from Predict, the model card from Train |
| No annotations, dataset versions or training | Ported from CL (annotations, curation, foundation training, versions, learning loop) and activelabel (splits, traditional training, extra curation, formats) |
| Activities queued one by one | A pipeline run turns blocks into activities on the existing queue, linked with `after` dependencies |

**Unchanged:** the activity queue (light / io / net / cpu / gpu:N, cancel, resume, reorder), the
worker JSON-lines protocol, SQLite with the server as only writer, the pure `workflow/` engine and
its editor (same code, new home, §9), tasks, jobs, items and item groups.

## 2. Concepts and data model

### 2.1 Glossary

- **Project** — classes, annotation types (as in CL `project.json`), the data store (tasks, jobs,
  items, annotations) and one pipeline.
- **Pipeline** — a versioned document of blocks, params and links; a **DAG** (retraining: §5.5).
  Proposal: **one pipeline per project**, branches allowed (Q3).
- **Block** — an instance of a block type (`import@1`, `train@1`…) with params and typed
  **dataset-level ports**.
- **Block run** — one execution: input fingerprint, params hash, activity (or activities), state,
  output manifest, sizes. A **pipeline run** groups the block runs started together.
- **Item store** — the project's live items and annotations, shared by every block exactly as CL's
  jobs share one project store. Blocks never copy images: ports carry **references** (item ids plus
  fingerprints). Curation and annotation change the store in place through CL's rules (exclude,
  trash, delete for good, label revisions).
- **Dataset version** — a **frozen** snapshot (item ids, label revisions, optional split parts,
  fingerprint): activelabel `datasets/v<N>.json` in SQLite.
- **Model version** — a Train output mirroring CL `models/m<N>/`: immutable card, fingerprints,
  status (candidate, current, archived, rejected), parent and lineage.
- **Artifact** — a file or folder a block run keeps, with role `input`, `output` or `tmp` (§6).

### 2.2 Dataset-level port kinds

These ports are separate from the per-item kinds of `workflow/ports.py`: image, detections and the
rest. The two sets never mix on one canvas (§4).

| Kind | Carries | Produced by | Notes |
|---|---|---|---|
| `items` | An ordered set of item ids from the store, plus its fingerprint (ids + label revisions + item states) | Import, Select items, Review, Annotate, Active-learning select, Predict (pre-annotate) | An input accepts **several links** (union, deduplicated, first order kept) |
| `findings` | Per-item or per-object findings of one check, with thresholds applied when read (CL) | Quality, Duplicates, Outliers, Label check, Class balance | Read by Review and by the Data view filters |
| `dataset` | A frozen dataset version, with or without split parts | Split, Export dataset (freeze on run) | Traditional Train requires one with parts |
| `model` | A model version, or "the current version of block X" | Train, model import (existing `models` table) | Predict, Evaluate, Active-learning select and Export model read it |
| `predictions` | One prediction run (existing `predictions` tables) | Predict | Evaluate and Active-learning select read it |
| `metrics` | A metrics report with `n` and intervals | Evaluate | Shown in the results panel |
| `file` | An exported file (zip, ONNX) | Export dataset, Export model | Kept as an output artifact |

### 2.3 Tasks and jobs (decision 4)

Rules mirror CL `projects/tasks.py`, activelabel `workspace/tasks_store.py`, this repo's D13 and
`tasks/splitting.py`:

- Every item belongs to exactly one **task**; a task is never empty (CL: a task whose last image is
  removed is removed). A task is split into **jobs** of `job_size` (default 50 images, or 50 frames of
  one video segment); stored job lengths keep a job's items when others leave; a job has a stage
  (annotation / validation / accepted), a state and an optional assignee, as today.
- **Each Import run** creates a **new task** (default, as CL "every import makes a new one", named
  `Task <n>` unless named) or **adds to an existing task**, whose new items go into new jobs at its
  end. CL allows adding only to an *open* task (`ImportTarget.task_id`); we propose any task (Q6).
- **Several Import blocks** may sit on one canvas (one per source or camera). An Import output is,
  by param, the items of all tasks the block created (default) or of its last run only.
- **Relations.** Annotation is organised by job (list, assignee, stage moves after review);
  curation findings are per item and filterable by task or job; delete for good removes the item
  from its job and task; a Split param can keep only items of jobs at stage *accepted* (off by
  default, Q9); Split can **group by task** (activelabel `GROUP_MODES`: none, task, cluster, folder,
  csv) so a whole task (one site, one day) lands in one part.

### 2.4 Annotations and provenance (from CL)

CL `labeling/labels.py` ported to the 03-architecture §3.1 entities (REGION, LABEL, SUGGESTION):
each label has a `source` (`human`, `corrected`, `confirmed`, `accepted_batch`), a revision and a
light history, and a model never overwrites a person. Suggestions carry Likely / Uncertain /
Don't-know levels and never count as labels; batch-accepting Likely suggestions does not count as
training by default (CL); bulk accept or reject by score range with a backup comes from activelabel
`annotations/bulk.py`. Deviation: tables instead of one JSON per image (D2), same fields and rules.

### 2.5 Item states and removal (decision 5)

States *active*, *excluded* (reasons duplicate, blurry, unusable, off_topic, other) and *trashed*
(restorable), as CL `data/media/exclusions.py` and `image_trash.py`. **Delete for good** runs the
removal listeners (CL, activelabel `workspace/image_removal.py`): labels, suggestions, tags,
findings, exclusions, embeddings, and the file when no other project uses it. It shows the impact
preview first (activelabel `images/delete-impact`), and a dataset version that held the item is
marked **incomplete**. **Exclude** is reversible and keeps the annotations, hidden from learning and
counts. So "removing an image removes its annotations" means delete for good (or emptying the
trash); excluding never does.

### 2.6 Lineage

Every block run records its input fingerprints and the runs that produced them, giving an exact
chain (Import run → Quality findings → Review → Split v3 → Train run → m7 → Predict run). Model
cards keep CL's parent and lineage (`ml/versions/lineage.py`); dataset versions keep activelabel's
`base_version`.

### 2.7 Entities

```mermaid
erDiagram
  PROJECT ||--|| PIPELINE : has
  PIPELINE ||--o{ PIPELINE_VERSION : "saved as"
  PIPELINE_VERSION ||--o{ BLOCK : contains
  BLOCK ||--o{ BLOCK_RUN : "runs as"
  PIPELINE_RUN ||--o{ BLOCK_RUN : groups
  BLOCK_RUN ||--o{ ACTIVITY : "queued as"
  BLOCK_RUN ||--o{ ARTIFACT : "input / output / tmp"
  BLOCK_RUN ||--o{ BLOCK_RUN : "consumed output of"
  PROJECT ||--o{ TASK : contains
  TASK ||--o{ JOB : "split into"
  TASK ||--o{ ITEM : contains
  ITEM ||--o{ REGION : has
  REGION ||--o{ LABEL : "classified by"
  ITEM ||--o{ SUGGESTION : "per model run"
  ITEM ||--o{ FINDING : "per check run"
  BLOCK_RUN ||--o{ FINDING : wrote
  BLOCK_RUN ||--o| DATASET_VERSION : "Split creates"
  DATASET_VERSION ||--o{ DATASET_MEMBER : "item, part, label revision"
  DATASET_VERSION ||--o| DATASET_VERSION : "base (inherit)"
  BLOCK_RUN ||--o| MODEL_VERSION : "Train creates"
  MODEL_VERSION ||--o| MODEL_VERSION : parent
  BLOCK ||--o| ITEM_GRAPH : "Predict holds (sub-graph)"
```

### 2.8 Which blocks create a dataset version (proposal, Q2)

- **Split** creates a version on every run: activelabel numbering, fingerprint, leak report and
  inheritance.
- **Export dataset** freezes what it exports. If its input is a version, it reuses that version.
  If its input is a live `items` set, it creates a version without parts.
- **Foundation Train** freezes its support and check ids into the **model card**, as CL does, not as
  a dataset version. CL has no first-class dataset version, and the card is enough to re-export.
- **Not versioned:** Import, Curation, Review and Annotate change the live store. Each of their runs
  records the output fingerprint, so a later block knows when it is stale.

## 3. Block catalogue

All blocks follow one contract (§9): a manifest (type, version, category, ports, params JSON
schema), a server **service** (validate, resolve inputs, build the activity spec, apply results), an
optional **worker** and optional **views**. Defaults, thresholds and flows are the source's unless
the block says otherwise.

**Reuse key.** **C&A** = copy and adapt, credited in the module docstring ("adapted from
karemdm/<repo> (Apache-2.0)"); **Vendor** = near-verbatim copy into `vendor/` (§9.4); **Size** =
estimated adaptation, S (days), M (one to two weeks), L (more). **Depend** (importing CL or
activelabel as packages) is not proposed: both are apps with JSON storage and their own servers,
which would bring a second store. **Deviations common to every block** (not repeated): JSON files
become SQLite rows (D2); the source job queue becomes an activity on our queue; vanilla-JS screens
become React screens keeping the source's layout and flow (D3).

### 3.1 Overview

| Block | Category | In → out | Queue | Time | Main reuse (repo: path) | How | Size |
|---|---|---|---|---|---|---|---|
| Import | Data | — → `items` | io | min | this repo `tasks/import*`; CL `projects/tasks.py`, `data/importing/`; activelabel `annotations/` | C&A | M |
| Select items | Data | `items`… → `items` | light | s | activelabel `images/filters.py`, `images/query.py` | C&A | S |
| Quality | Curation | `items` → `findings` | cpu | min | CL `ml/curation/health.py`; activelabel `curation/checks/quality.py` | C&A | S |
| Duplicates | Curation | `items` → `findings` | gpu/cpu | min | CL `data/groups.py`, `ml/curation/duplicates.py`, `ml/curation/leaks.py`; activelabel pHash and keep rank | C&A | M |
| Outliers | Curation | `items` → `findings` | gpu/cpu | min | CL `ml/embeddings/unknown.py`; activelabel HDBSCAN and kNN density, `curation/uniqueness/scores.py` | C&A | M |
| Label check | Curation | `items` (+`model`) → `findings` | gpu/cpu | min | CL `ml/curation/label_check.py`, `labeling/checks/`; activelabel `curation/label_check/` | C&A | M |
| Class balance | Curation | `items` → `findings` | light | s | activelabel `curation/checks/distributions.py`, `curation/similarity/class_pairs.py` | C&A | S |
| Review | Curation | `items` + `findings`… → `items` | human | human | CL exclusions, image_trash, projection, clusters, picks; activelabel keep rank and delete impact | C&A | L (UI) |
| Annotate | Labelling | `items` (+`model`) → `items` | human (SAM service) | human | CL `labeling/` (boxes, shapes, checks, review_store), `ml/segmentation/sam*.py` | C&A | L (UI) |
| Predict / Pre-annotate | Inference | `items` + `model` → `predictions` (+`items`) | gpu/cpu | min–h | this repo `workflow/` and `workers/run_workflow.py`; activelabel `preannotate/`, `training/workers/open_vocab.py` | keep + C&A | M |
| Split | Datasets | `items` → `dataset` | cpu | s–min | activelabel `datasets/` (splitter, groups, inherit, leaks, video_gaps, stale) | C&A | M |
| Train | Models | `dataset` or `items` → `model` | gpu:N/cpu | h | traditional: activelabel `training/`; foundation: CL `ml/catalog/`, `ml/core/runner.py`, `ml/workers/` | C&A + Vendor | L |
| Evaluate | Models | `model`… + `dataset`/`items` → `metrics` | gpu/cpu | min | CL `ml/measure/compare.py`; activelabel `training/workers/coco_metrics.py`, `metric_ci.py`, `curves.py` | C&A | M |
| Active-learning select | Learning | `items` (+`model`) → `items` | gpu/cpu | min | CL `ml/embeddings/ranking.py`, `ml/curation/picks.py`; activelabel `active_learning/` | C&A | M |
| Export dataset | Data | `items`/`dataset` → `file` + `dataset` | io | min | activelabel `exporting/` (coco, yolo, masks, version); CL `data/export/split.py` | C&A | S |
| Export model | Models | `model` → `file` | cpu | min | CL `ml/versions/model_export.py`; activelabel `training/workers/export_onnx.py`, `onnx_check.py` | C&A | S |

### 3.2 Import

- **Purpose.** Images, videos and/or annotations into a task (§2.3).
- **Params.** Source (folder, upload); media; target task (new with name and `job_size` 50, or an
  existing task); annotation format (none, COCO, YOLO incl. pose, Pascal VOC, CVAT XML images and
  video, MOT, class folders, regression CSV); mode replace / merge / add with a backup; class
  mapping; video frame step.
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

Glue that picks a subset by task, job or stage, state, tag, class, annotation status (unlabelled,
has suggestions, reviewed), finding, or a random sample; sort and limit. Filters become keyset
queries (03 §4). Reuse: activelabel `images/filters.py`, `images/query.py` (C&A, S).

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
  components (CL `data/groups.py`), which feed Split; a similar band 0.90 up to the threshold for
  review only (CL `duplicates.py`); optional pHash pairs at Hamming ≤ 6 with union-find and the
  **keep rank** (more reviewed objects, fewer problems, larger, sharper) that a person overrides
  (`kept_by_hand`, activelabel); leaks when a dataset version exists (CL `leaks.py`).
- Embeddings come from the shared cache keyed by (SHA, extractor_fp) (§9.2); weights need consent.
- **Deviation.** Today's dhash groups stay for frames and speed; DINOv2 groups replace them for
  splits once computed (Q11).
- **Reuse.** C&A CL (M); activelabel `images/similarity_index.py` and keep rank (S).

### 3.6 Outliers

Images far from every example and import-batch drift (CL `ml/embeddings/unknown.py`); HDBSCAN noise
plus kNN-density outliers at 3 IQR, at most 10% (activelabel); uniqueness score (activelabel
`curation/uniqueness/scores.py`). Reuse: C&A, M. HDBSCAN is a new dependency to approve.

### 3.7 Label check

- **Without a model.** Geometry: tiny, duplicate at IoU > 0.9, box inside box, self-intersection,
  islands (CL `labeling/checks/`); never blocks saving, ignorable per object.
- **Classification and anomaly.** kNN vote plus ridge head with group k-fold and a
  confident-learning cut (CL `label_check.py`).
- **With a `model` input.** Detection, instance, keypoints: missing, spurious and wrong-class objects
  by IoU matching (activelabel `curation/label_check/objects.py`); classification mistakenness and
  hardness (`scores.py`).
- **Reuse.** C&A, M. Deviation: none beyond merging both repos' checks into one block.

### 3.8 Class balance

Per-class counts, objects per image, box sizes (activelabel `distributions.py`) and class pairs that
embeddings confuse (`class_pairs.py`); CL has no balance report. Informs Split and the Train
imbalance options; removes nothing. Reuse: C&A, S.

### 3.9 Review (human block)

- **Actions.** Exclude with a reason, trash, delete for good (with the impact preview), keep one
  image of a group, ignore a finding. CL's rule holds: nothing is removed automatically.
- **Ports.** `items` plus any number of `findings` → `items` (active items left).
- **View.** Grid filtered by finding with CL tiles, similarity map (CL `projection.py`,
  `clusters.py`: PCA → k-means → UMAP), named selections, diverse picks (`picks.py`), text search
  (CL `ml/search/`, SigLIP 2).
- **Rule-based removal (proposal, Q1).** Optional `auto_exclude` lists finding kinds to exclude
  without review; never deletes for good; off by default. Deviation from CL (manual only): opt-in.
- **Done** on **Mark reviewed** (§5.3). Reuse: CL backend C&A (M); React view mirrors CL (L).

### 3.10 Annotate (human block)

- **Tools.** Boxes, polygons with holes, masks; click-to-segment with SAM 2.1, MobileSAM or SAM-HQ
  through the resident SAM service (CL `ml/segmentation/sam.py`, `sam_cache.py`); masks from boxes.
- **Suggestions** from the optional `model` input, accepted, corrected or rejected (CL
  `labeling/boxes/accept.py`, `batch.py`, `review_store.py`); provenance on every label (§2.4).
- **Jobs.** Stages annotation → validation → accepted, as today. **Done** on **Mark done** or when
  every job is accepted (param). The output fingerprint changes with every saved label.
- **Reuse.** CL `labeling/` backend C&A (M); SAM worker Vendor + C&A (S); the annotator UI is a
  React and Konva rewrite of CL's screens (L), the biggest new frontend piece.

### 3.11 Predict / Pre-annotate

- **Purpose.** Run a model or a per-item inference graph (§4) over the items.
- **Params.** Mode *predictions only* or *pre-annotate* (writes suggestions); sub-graph reference;
  activelabel pre-annotation settings (confidence, NMS, TTA with mirror and WBF, tiles, class
  filter); open-vocabulary prompts for OWLv2 and Grounding DINO (activelabel
  `training/workers/open_vocab.py`).
- **Behaviour.** Pre-annotations are ignored by dataset versions until reviewed (activelabel).
  Today's prediction runs, partial results, per-region report, exports and per-item resume stay.
- **Reuse.** Keep `tasks/predictions.py`, `workers/run_workflow.py` (S); C&A activelabel
  `preannotate/` options (S).

### 3.12 Split (traditional only)

- activelabel `datasets/` as is: train/val/test 70/20/10 or K-fold (2–10) plus test, deterministic
  seed; iterative multi-label stratification, rarest class first; near-duplicate groups and video
  frames together, optional group by task, cluster, folder or CSV; video safety gaps
  (`video_gaps.py`); leak report by SHA, pHash and embeddings (`leaks.py`); inheritance with
  `base_version` and `lock_test` (`inherit.py`), key for retraining; staleness (`stale.py`);
  pre-annotations and excluded items left out.
- **Validity.** Feeds only traditional Train, Evaluate or Export dataset.
- **Deviation.** None; activelabel's 70/20/10 wins over CL's 70/15/15 export default.
- **Reuse.** C&A, M.

### 3.13 Train

The user picks (decision 9): **type** (traditional / foundation) → **task** (classification,
detection, instance or semantic segmentation, anomaly for foundation, keypoints for traditional) →
**family** (network) → **kind** (traditional start: transfer, finetune, scratch; foundation CL
approach: memory, matching, finetune with LoRA where offered, normal_only, derived).

- **Traditional** (activelabel `training/`). Catalogue: torchvision detectors (Faster R-CNN,
  RetinaNet, SSDlite, FCOS), Ultralytics YOLO (gated, §10), DETR and RT-DETR, Mask R-CNN,
  Mask2Former, DeepLabV3, FCN, LR-ASPP, SegFormer, smp U-Net family, timm classifiers, keypoints,
  regression. Run config (`training/runs/config.py`): single, grid, random or replicas; optimiser,
  scheduler, EMA, AMP; imbalance options; augmentation presets; tiling. Resume from checkpoint.
  Input: a `dataset` with parts (required).
- **Foundation** (CL). Family manifests (`ml/catalog/families.py`, `ml/families/<id>/manifest.json`)
  and components (`components.py`): DINOv2/v3, SigLIP 2, PE, BioCLIP, TIPS backbones; SAM 2.x;
  OWLv2, RF-DETR, D-FINE, DEIMv2, Mask R-CNN; anomaly families. memory refits on every label with
  no split; matching is training-free; finetune makes CL's own internal grouped, stratified
  train/val split (`ml/core/split.py`), so the user never places a Split block. CL's ~20% held-out
  set, labelled blind, measures it. Resume from `last.pt`; restart when examples changed. Input:
  `items`; a `dataset` input is refused ("Foundation training does not use a split; connect the
  items directly").
- **Both.** Output `model`: version m<N> with card, fingerprints, parent, status *candidate*;
  manual promotion with CL's paired bootstrap verdict (`ml/measure/compare.py`). Type and family may
  change between runs; lineage records it (decision 10). CL `ml/learning/advice.py` shows a hint
  ("about 50 examples per class and memory stopped improving: try finetune or a traditional
  model"). gpu:N or cpu with smaller defaults; hours.
- **Reuse.** activelabel `training/workers/*` (spec.json in, JSON lines out) Vendored (S each);
  its runner and config C&A (M). CL `ml/core/runner.py`, `protocol.py`, `resume.py`,
  `train_run.py`, `ml/workers/finetune.py`, `det_finetune.py`, `_lora.py`, `_checkpoint.py`,
  family workers, `ml/catalog/`, `ml/envs/devices.py` Vendor or C&A (L overall).
- **Deviation.** One block for both repos' catalogues, filtered by type.

### 3.14 Evaluate / compare

Measures one or more versions on the test part of a `dataset` or on CL's held-out set: COCO mAP50
and mAP50-95 (checked against pycocotools), mask mAP, mIoU, Dice, accuracy, macro-F1, confusion
matrix, AP by size, threshold curves, bootstrap CIs and quality alerts (activelabel), paired
bootstrap verdict between two versions (CL). Always `n` and intervals. Reuse: C&A, M.

### 3.15 Active-learning select

Cold start farthest-first; with a model, margin uncertainty mixed with diversity plus random picks
(CL `ml/embeddings/ranking.py`). activelabel `active_learning/` adds per-task strategies
(classification entropy, margin, least confidence; detection object entropy, mean or lowest box
confidence, count disagreement; segmentation pixel confidence), k-center or balanced k-means among
the 3×N most uncertain, and round records (`rounds.py`). Ports: `items` pool (+`model` or
`predictions`) → ranked `items`, usually into Annotate. Reuse: C&A, M.

### 3.16 Export dataset

COCO, YOLO, masks or class folders as a zip, from a version or a live set (frozen, §2.8); optional
CSV manifest. Reuse: activelabel `exporting/` (C&A, S).

### 3.17 Export model

ONNX opset 17 with a check run, or TorchScript (CL `ml/versions/model_export.py`, activelabel
`training/workers/export_onnx.py`, `onnx_check.py`; C&A, S). The ONNX is registered in `models` so
a Predict sub-graph can use it.

### 3.18 Validity rules (checked on save and on run)

| Rule | Code |
|---|---|
| No cycles | `pipeline_cycle` |
| A port links only to the same kind; `items` inputs accept several links, others one | `port_kind_mismatch`, `port_single_link` |
| Traditional Train needs a `dataset` with parts from Split | `train_needs_split` |
| Foundation Train refuses a `dataset` input | `foundation_no_split` |
| Split input must contain annotations of the chosen task type | `split_no_labels` (on run) |
| Evaluate needs a measure set: a test part, or a foundation model with a held-out set | `evaluate_no_measure_set` |
| Label check on detection without a model runs geometry only | `label_check_geometry_only` (warning) |
| Predict needs a model input or a sub-graph with pinned models | `predict_no_model` |
| Ultralytics family needs an accepted licence | `licence_required` (on run) |
| A foundation family needs weights consent | `weights_consent_required` (on run, CL) |

As in the editor today, an invalid **save** is refused. A draft may be invalid, and it shows its
issues on the canvas.

### 3.19 An example canvas (illustration only, not a template)

```mermaid
flowchart LR
  I1[Import: site A] --> Q[Quality]
  I2[Import: site B] --> Q
  I1 --> D[Duplicates]
  I2 --> D
  Q --> R[Review]
  D --> R
  R --> AL[Active-learning select]
  AL --> A[Annotate]
  A --> TF[Train: foundation / detection / OWLv2 / matching]
  TF -. model .-> A
  A --> S[Split: group by task, lock test]
  S --> TT[Train: traditional / detection / RT-DETR]
  TT --> E[Evaluate]
  TF --> E
  TT --> X[Export model: ONNX]
  TT --> P[Predict]
```

The dotted link is a `model` input that feeds suggestions to Annotate. It is not a cycle, because
Annotate reads "the current version of block TF" at run time (§5.5).

## 4. Where the per-item inference graph goes

Today's engine (Detect, Classify, Slice/Stitch, Crop, Condition, filters, NMS, segmentation,
zero-shot, SAM refine) is an item-level DAG with item-level ports.

| Option | What it means | For | Against |
|---|---|---|---|
| **A. Sub-graph inside Predict** | The Predict block holds a reference to an item graph, and "Edit graph" opens today's editor | Keeps the whole engine, editor, validation, drafts and sample test unchanged. The project canvas stays readable and dataset-level. The port kinds never mix | Two editors to learn, though they share one React Flow layer (§9.3) |
| B. Flatten onto the canvas | Item-level blocks sit next to Train and Split | One canvas | It mixes two granularities (per item vs per dataset) and two type systems; graphs get large; the runner must split the canvas into per-item and per-dataset regions; staleness and caching rules collide |
| C. Graph library | Item graphs are a project resource (today's `workflow_versions`), and any Predict block picks one by name and version | Several Predict blocks share one graph; versions stay | One more list to manage |

**Recommendation: A with C's storage.**
- An item graph is a versioned project resource (today's table, renamed `item_graph_versions`).
- A Predict block references one, and "Edit graph" opens it in place.
- A Predict block with only a `model` input and no graph gets an implicit graph:
  Input → Detect or Classify → Output, built from the model's task.

Grounded models (zero-shot, SAM refine) stay item blocks inside the graph.

## 5. Execution

### 5.1 Run controls (decision 11)

**Run block** (this block on its current inputs; refused with `input_not_ready` when an input never
ran), **Run from here** (this block, then every stale block downstream in topological order), **Run
pipeline** (every stale block), and **Cancel** (a block run or the whole pipeline run).

### 5.2 Staleness and caching

- Each block run stores its input fingerprint = hash(type@version, params hash, each input's
  fingerprint), a Merkle key as in D11. **Up to date** when the current fingerprint equals the last
  successful run's; **stale** otherwise (new items or labels, changed params, upstream re-run).
  "Run pipeline" skips up-to-date blocks, reusing cached outputs.
- Read-time thresholds (Quality, Duplicates bands) are outside the params hash, so changing them
  never invalidates (CL).
- `items` fingerprints include label revisions and item states: annotating ten images makes Split
  and Train downstream stale, and the canvas shows it. A `model` link bound to "current version of
  block X" fingerprints the version id, so promoting makes its consumers stale.

### 5.3 Human blocks

Review and Annotate have no worker. Running one **opens** it: state *waiting for people*, with a
person badge and the remaining count. In a pipeline run their downstream waits while independent
branches go on, until **Mark done** / **Mark reviewed** or the done rule (Annotate: all jobs
accepted).

### 5.4 Mapping onto the activity queue

```mermaid
sequenceDiagram
  participant UI
  participant API as orchestration (server)
  participant Q as activity queue
  participant W as worker (blocks/<id>/worker.py)
  UI->>API: POST /pipeline/runs (scope block, from or all; block id)
  API->>API: plan stale blocks (pipeline/planning), freeze input fingerprints
  API->>Q: one activity per runnable block, after: upstream activities
  Q->>W: spec.json (inputs as resolved refs, params, run folder)
  W-->>Q: JSON lines (progress, epoch, result, done)
  Q-->>API: result → write queue (findings, versions, suggestions)
  API-->>UI: SSE block_run.updated
```

- **Kinds.** Each block registers activity kinds in the existing `KindRegistry`, e.g.
  `block.import` (io), `block.quality` (cpu), `block.train` (`ActivityNeeds.COMPUTE`, gpu:N when
  present). Weights downloads are separate `net` activities placed first (CL consent).
- **Concurrency.** Independent branches queue in parallel within queue limits. Two runs of one block
  never overlap: refused with `block_run_active`, or queued after it inside "Run pipeline".
- **Cancel** uses the cancel file and process-tree kill; a pipeline cancel cancels its waiting and
  running activities. **Resume** keeps per-kind levels shown in the UI (Train `exact` or `epoch` per
  family, Predict per item, Import no).
- **Failures.** A failed block stops its downstream in that run; other branches finish; the block
  shows the error and Retry; the pipeline run ends *partly failed*.

### 5.5 Retraining (decision 10): re-run, not a canvas cycle

| Option | For | Against |
|---|---|---|
| **A. Re-run the same path with more data** (recommended) | DAG stays acyclic, so planning, staleness and validation stay simple; each Train run is a new version with lineage, as every CL learn makes m<N+1> | The loop is not drawn |
| B. A loop block or back edge | Shows the cycle | Needs loop semantics (stop rule, iteration state); ambiguous staleness; neither source repo has it |

- Annotate, Predict and Active-learning select take a `model` link resolving to "current version of
  block X", drawn dotted; it is not a DAG edge cycle.
- **A round** is "Run from here" on Active-learning select: Annotate (waits for people) → Train →
  Evaluate; the user promotes; the next round uses the new current model.
- **Auto-learn** (CL `ml/learning/auto_learn.py`) is a Train param, off by default: after N new
  examples it queues the block's run; it never changes labels nor promotes.
- **Switching to traditional:** add Split and a traditional Train on the same Annotate output;
  Split's `lock_test` inheritance keeps test stable across rounds; the advice hint says when.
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
      input.json                       resolved inputs: refs + fingerprints (kept)
      output/                          manifest.json, model weights, export zips, reports (kept)
      tmp/                             checkpoints, worker scratch, intermediate files (removable)
      activity/                        activity folder (cancel file, logs) as today
```

Inputs are references, so small: the manifest plus frozen id lists for a reproducible re-run.
Outputs hold the heavy, non-rebuildable files. Tmp holds the rest; a Train run's `last.pt` stays in
`tmp/` while the run is resumable, and the final weights move to `output/` on success.

### 6.2 In SQLite (new tables, Alembic)

`pipelines`, `pipeline_versions` (document JSON and hash, mirroring `workflow_versions`);
`pipeline_runs`, `block_runs`, `artifacts` (role, path, bytes); `item_states`, `findings`; `regions`,
`labels`, `suggestions` (03 §3.1); `dataset_versions`, `dataset_members`; model versions as new
columns of `models` (source, status, parent, card); `item_graph_versions` (today's
`workflow_versions`, renamed).

### 6.3 Remove buttons and policy (decision 12)

- **Clear temporary files** — per run and per block; always allowed except while a run is active;
  on a resumable run it warns "resume will no longer be possible".
- **Remove output / input** — per run; asks first, listing dependents (model versions used by
  Predict, dataset versions used by Train). The run row stays with `output_removed`, consumers turn
  stale, lineage keeps the fingerprints. A *current* model version cannot be removed until another
  is promoted.
- **Automatic tmp cleanup** after a successful run: a setting, off by default, run only when the
  queue is idle (CL `ml/core/auto_clear.py`).
- **Clear cache** (embeddings, unused weights) is workspace-level, as CL `ml/core/caches.py` and
  `cleanup.py`.
- Every run shows input, output and tmp sizes; the project shows the total (§7.1).

### 6.4 Project deletion

Always removes `projects/<pid>/` (every run's input, output and tmp), its SQLite rows (cascade), and
the blobs and embeddings no other project uses (CL `purge.free_store`). Proposal: CL's two steps —
delete moves the project to a **trash**, the purge runs when the trash is emptied
(`ml/core/project_trash.py`); the confirmation states the size (Q8).

## 7. UX

### 7.1 Home screen

- **Projects list** (search, sort): name, annotation types, items, tasks, labelled share, pipeline
  state (idle / running n blocks / waiting for people / failed), last activity, disk use.
- **Primary action: New project** — the current wizard without the template step (Basics with name
  and annotation types, Classes, Review); Create opens the empty canvas.
- **What else (proposal):** Import / Export project package (activelabel
  `workspace/package_export.py`); **Trash** with restore and empty (CL); workspace **storage**
  (cache, weights, trash) with Clear actions; **Activity** link with running and waiting counts;
  **Settings** (devices, accepted licences, weights consent, language, theme).
- **Empty state:** one sentence, New project, a docs link. No templates, no example pipeline.

### 7.2 Project canvas

- **Reuses the editor** (screens/workflow-editor.md): React Flow canvas, palette, inspector,
  toolbar, validation strip, local draft, save conflict, undo, tidy (dagre), list view. Per decision 16
  the canvas is the map; double-clicking a block (or *Open*) goes to that stage's full screen.
- **Palette by category:** Data (Import, Select items, Export dataset); Curation (Quality,
  Duplicates, Outliers, Label check, Class balance, Review); Labelling (Annotate); Inference
  (Predict); Datasets (Split); Models (Train, Evaluate, Export model); Learning (Active-learning
  select); one plain sentence each.
- **Node:** name, category icon, state chip, one key count ("1,240 images · 3 tasks", "m7 current ·
  mAP50 0.71 ± 0.03", "84 to review"), ports coloured by kind.
- **States:** never run, up to date, stale, queued, running n%, waiting for people, failed,
  cancelled, output removed — each with an icon and a word, never colour alone.
- **Toolbar:** Run pipeline (primary), Run block, Run from here, Cancel, Save version, run status.
- **Right panel:** *Settings* (schema-generated inspector plus fields from
  `frontend/src/blocks/<id>/`); *Results* (last run, history, input / output / tmp sizes with
  **Remove** and **Clear temporary files**); *Open* (the block's full-page view at
  `/p/:pid/blocks/:bid/<view>` with a back link: tasks and jobs, review grid, annotator, prediction
  results, model card and versions, metrics). A bottom strip lists the run's activities.

### 7.3 Newcomer and expert

Newcomer: the empty canvas says "Start with Import"; a free output port shows **Next** chips with
the valid follow-ups of §3.18 (after Import: Quality, Duplicates, Annotate, Select items) —
suggestions, never a fixed path; source defaults; messages say what to do. Expert: keyboard quick
add, multi-select, Run from here on a selection, advanced params folded, list view, URL state.

### 7.4 Responsive

Desktop (≥ 1024 px) full canvas; tablet with palette and panel as drawers, annotator usable by
touch; phone (≤ 639 px) a read-only block list with states, run controls, results and the review
grid, no annotation or graph editing. Screen specs (screens/home.md, screens/project-canvas.md) are
written and checked by the designer before coding (design-first rule).

## 8. Migration from today's code

| Today | Fate |
|---|---|
| `workflow/` engine, blocks, validation, hashing, migrations | **Kept**. It moves to `inference_graph/` (§9.6) and becomes the inside of Predict. Hashing and planning ideas are reused by `pipeline/` |
| Workflow editor (`frontend/src/workflow/`) | **Reshaped**. The React Flow layer, inspector form, draft, history and tidy move to `frontend/src/graph/`, shared by the project canvas and the item-graph editor |
| Workflow test on a sample (#161) | **Kept** inside the item-graph editor |
| Predict page and run detail, prediction tables, exports | **Reshaped** into the Predict block's results view. `/deploy/predict` redirects to the canvas |
| Data pages (tasks list, import wizard, task detail with jobs) | **Reshaped**: import becomes the Import block's inspector and view; tasks and jobs become the Data view opened from Import and from the sidebar |
| Template catalog backend (#142: blank, detect, smallObjects) | **Kept as item-graph starters** only, in the Predict sub-graph's empty state ("Start from: blank / one detector / small objects"). Never a project pipeline. See Q10 |
| Wizard template step, editor empty-state template dialog | **Retired** |
| Placeholder pages (overview, data quality, item and video detail, label, train, results, models, deploy export, settings) | **Retired** as stage pages. Their content returns as block views. Settings moves to Home |
| Stage sidebar (D9) | **Reshaped**: Canvas (default), Data, Models, Activity, Settings. A new decision row is needed (supersedes D9 and D5's "workflow is the project" wording) |
| Activity queue, kinds, workers protocol | **Kept**. New kinds per block |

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
    artifacts/       run folders, input/output/tmp, sizes, remove, purge
    licences/        licence gate and weights consent          (activelabel licences.py, CL weights.py)
    ml/              worker-side shared: emit protocol, model runtime, ONNX sessions, checkpoints
  project_data/      projects, classes, tasks, jobs, items, item states, annotations,
                     findings, dataset versions, model versions (the one store API)
  pipeline/          PURE: document, port kinds, block contract, validation, planning, staleness
  inference_graph/   PURE engine (today's workflow/), blocks/<id>/ for item-level blocks
  orchestration/     pipeline versions, pipeline runs, block run -> activity, events
  blocks/
    _registry.py     discovers blocks/<id>/manifest.py (adding a block = adding a folder)
    import_data/  select_items/  quality/  duplicates/  outliers/  label_check/
    class_balance/  review/  annotate/  predict/  split/  train/  evaluate/
    al_select/  export_dataset/  export_model/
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
blocks/train/
  manifest.py      type id, version, category, ports, activity kinds (pure)
  params.py        pydantic params schema; JSON schema for the inspector (pure)
  validation.py    block-specific rules of §3.18 (pure)
  service.py       server side: resolve inputs, build spec.json, apply results via project_data
  worker.py        worker side: reads spec.json, emits JSON lines (may import torch)
  routes.py        optional extra endpoints (e.g. promote, model card)
  traditional/ foundation/   sub-modules when a block is large (still inside its folder)
```

### 9.3 Frontend tree

```text
frontend/src/
  app/             routes, shell, providers                                    (today)
  common/          ui pieces (FormField, CursorPager, ScrollRegion, StatusBadge, formatters),
                   api client, i18n helpers, hooks (useMediaQuery, useDebounced)
  graph/           shared React Flow layer: canvas, ports, quick add, connect dialog,
                   history, tidy, viewport, schema-driven inspector form
  home/            projects list, new project wizard (no template step), trash, storage
  canvas/          project canvas: palette, block node, run controls, results panel
  inference-graph/ item-graph editor (today's workflow/, on graph/) and sample test
  blocks/<block_id>/
    index.ts       registers inspector extras, results panel and views
    Inspector.tsx  optional fields the schema form cannot express
    Results.tsx    the Results tab body
    views/         full-page views (e.g. annotate/Annotator.tsx, review/ReviewGrid.tsx)
    i18n/en.json, pt.json
  activity/        activity page and event bus                                 (today)
```

### 9.4 Tests and vendored code

- **Python tests** mirror src: `tests/vision_workflow_builder/blocks/train/test_service.py`.
  Frontend tests mirror `frontend/src` under `frontend/tests/`, as today. The no-duplicates rule
  holds: shared behaviour is tested once, in `common/`.
- **Adapted code** (C&A) lives in the block or `common/` module. Its docstring says "adapted from
  karemdm/<repo> (Apache-2.0): <path>".
- **Vendored code** keeps the upstream file layout under `vendor/<repo>/`, a header with repo, path
  and commit, and a row in `vendor/sources.toml`.
  - Only `worker.py` files and `common/ml/` may import `vendor/`.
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
  vendor --> workers_side[blocks/*/worker.py, workers/]
  common_pure --> workers_side
  ig --> workers_side
```

An arrow means "may be imported by".

- **Pure packages:** `pipeline/`, `inference_graph/` and `common/` except `common/ml/`. They import
  only the standard library, pydantic, numpy and Pillow, and themselves. Never storage, web or heavy
  ML.
- **Block manifest, params and validation files** import only `pipeline/` and `common/` (pure).
- **Service and routes files** may import `project_data/`, `orchestration/`, `activities/`,
  `common/`, and their own block's pure files. They never import another block.
- **`worker.py`** may import pure packages, `common/ml/`, `vendor/` and heavy ML. It never imports
  storage, `project_data/`, orchestration or web (07-block-execution, generalised).
- **`web/`** imports blocks only through `blocks/_registry.py`.
- **Frontend.** `blocks/<id>` may import `common/`, `graph/` and `canvas/` public types. It never
  imports another block. An ESLint `no-restricted-imports` rule enforces this.

### 9.6 Mapping today's modules

| Today | New home |
|---|---|
| `workflow/` (engine) and `workflow/blocks/*.py` | `inference_graph/` and `inference_graph/blocks/<id>/spec.py` |
| `workers/blocks/detect.py`, `classify.py`, `classifier.py` | `inference_graph/blocks/detect/worker.py`, `classify/worker.py` |
| `workers/blocks/model_runtime.py`, `onnx_sessions.py`, `yolo.py` | `common/ml/` |
| `workers/run_workflow.py`, `results_index.py`, `report_export.py` | `workers/run_item_graph.py`, `blocks/predict/` |
| `tasks/importing.py`, `import_preview.py`, `import_apply.py`, `workers/import_data.py`, `import_scan.py` | `blocks/import_data/` |
| `tasks/service.py`, `jobs.py`, `splitting.py`, `transitions.py`, `views.py`, `item_images.py` | `project_data/tasks/` |
| `tasks/predictions.py`, `prediction_results.py`, `prediction_export.py`, `workflow_runs.py` | `blocks/predict/` |
| `tasks/workflow_tests.py` | `inference_graph/` (sample test service) |
| `media/` | `common/imageio/`, `common/similarity/` |
| `models/` | `project_data/models/` + `common/ml/onnx_header.py` |
| `projects/` (service, catalog, validation) | `project_data/projects/`. `workflow_versions.py` goes to `orchestration/item_graphs.py` |
| `workflow/templates/` | `inference_graph/starters/` |
| `frontend/src/workflow/` | `frontend/src/graph/` + `frontend/src/inference-graph/` |
| `frontend/src/data/` | `frontend/src/blocks/import_data/` + `common/` pieces |
| `frontend/src/predict/` | `frontend/src/blocks/predict/` |
| `frontend/src/projects/` | `frontend/src/home/` |

The moves are mechanical PRs with no behaviour change. Each one is done before the new code that
needs the new home, so no code is duplicated in the meantime.

## 10. Licences

- **Ultralytics YOLO (AGPL-3.0).**
  - **Training.** The traditional catalogue lists it. Training, and installing its package, needs
    the explicit acceptance of activelabel `training/environment/licences.py`: licence id, name and
    date, stored in workspace settings. This matches D12, where copyleft is opt-in.
  - CL refuses copyleft families outright (`REFUSED_LICENCE_KINDS`). We follow activelabel's gate
    because YOLO is wanted among the traditional models. See Q12.
  - **Inference.** The ONNX path in `common/ml/yolo.py` (numpy only) does not import Ultralytics.
    However, weights produced by Ultralytics carry its licence terms. The model card shows the
    licence of the family that produced it.
- **Foundation weights** download only with consent, as in CL `ml/catalog/weights.py`:
  - pinned revision, SHA-256 and size;
  - refused before queueing with `weights_consent_required`, which carries the size and licence;
  - `research_only` families ask to accept their terms, and the UI says "non-commercial".
- **Extra dependencies.** HDBSCAN, smp, timm and others need approval before they are added.
  `pip-licenses` runs in CI as today.

## 11. Delivery plan (small PRs, backend foundations first)

Screen specs are written first and run as a parallel design track. Backend milestones do not wait
for them.

**M0 — Specs (design track)**
1. Screen spec: home (projects, create without template step, trash, storage).
2. Screen spec: project canvas (palette, node states, run controls, results panel, remove buttons).
3. Screen specs for block views: Review grid, Annotator, Train model card and versions, Split preview.

**M1 — Code layout moves (no behaviour change)**
4. Create `common/` and move `media/` and the geometry, hashing and ML runtime helpers. Extend the
   layer rule test.
5. Rename `workflow/` to `inference_graph/` and its blocks into per-block folders, with workers
   alongside.
6. Move `tasks/` to `project_data/tasks/`, and the import and predict code to `blocks/import_data/`
   and `blocks/predict/`.
7. Frontend: extract `graph/` from `workflow/`, and add `common/` and `blocks/` folders with an
   ESLint import rule.

**M2 — Pipeline foundations**
8. `pipeline/` pure package: document, dataset port kinds, block contract, validation codes, planning.
9. `blocks/_registry.py` and the manifest discovery, plus a `GET /blocks/pipeline` catalogue.
10. `pipeline_versions` table, plus save, list and validate endpoints (mirror workflow versions).
11. `pipeline_runs`, `block_runs` and `artifacts` tables, plus run folders in `common/artifacts/`.
12. Orchestration: block run → activity with `after` dependencies, fingerprints and staleness.
13. Run endpoints: run block, run from here, run pipeline, cancel. SSE `block_run.updated`.
14. Remove endpoints: clear tmp, remove output and input with the dependents check.
15. Project delete to trash, plus purge of runs, rows, blobs and embeddings (CL project_trash, purge).

**M3 — Store**
16. `regions`, `labels` and `suggestions` tables with provenance and revisions (CL labeling/labels.py).
17. Item states (exclude, trash, delete for good), removal listeners and the delete-impact endpoint.
18. Tasks: import into a new or existing task, job lengths, and the empty-task rule (CL projects/tasks.py).
19. `findings` table and read-time thresholds.
20. `dataset_versions` and `dataset_members`. Model versions extend `models` (status, parent, card).

**M4 — Data blocks**
21. Import block wrapping the current import, with task options.
22. Annotation import formats into `common/formats/` (COCO, YOLO, VOC, CVAT, MOT, folders), with staging.
23. Select items block.
24. Export dataset block (COCO, YOLO, masks zip).

**M5 — Curation blocks**
25. Embeddings cache and extractor worker (CL), with weights consent.
26. Quality block (CL health plus activelabel extras).
27. Duplicates block (DINOv2 groups, similar band, pHash, keep rank, leaks).
28. Outliers block (CL unknown and drift, activelabel HDBSCAN and uniqueness).
29. Label check block (geometry checks, CL label_check, activelabel object checks).
30. Class balance block.
31. Review block backend: actions, auto-exclude param, mark reviewed.

**M6 — Annotation**
32. Annotation API: boxes, shapes, masks, revisions, 409 on conflict.
33. Resident SAM service (CL sam, sam_cache), with the CPU fallback.
34. Suggestions accept, correct and reject, and bulk by score with backup.
35. Annotate block: job stages and done rule.

**M7 — Predict and datasets**
36. Predict block with sub-graph reference, implicit graph, and pre-annotate mode writing suggestions.
37. Open-vocabulary pre-annotation option (activelabel open_vocab).
38. Split block (activelabel datasets/), with preview and leak report.
39. Split inheritance (`base_version`, `lock_test`) and staleness.

**M8 — Training**
40. Foundation catalogue: CL families, components, envs and devices.
41. Foundation Train: memory and matching.
42. Foundation Train: finetune and LoRA, with resume.
43. Traditional catalogue and licence gate (activelabel).
44. Traditional Train worker (vendored activelabel workers) and run config, with resume.
45. Model versions: promote with paired bootstrap, lineage, and advice hint.
46. Evaluate block (metrics with CIs, compare).
47. Export model block (ONNX opset 17, check, register in models).

**M9 — Learning**
48. Active-learning select block (CL ranking plus activelabel strategies, rounds).
49. Auto-learn Train param (CL auto_learn).

**M10 — Frontend (starts after M2 and its spec; runs in parallel with M3–M9)**
50. Home screen per spec.
51. Wizard without the template step. Retire the template dialog.
52. Project canvas on `graph/`: palette, nodes, save, validation.
53. Run controls, block states over SSE, and the pipeline-run strip.
54. Results panel with sizes, Remove and Clear temporary files.
55. Block inspectors and results for Data and Curation blocks.
56. Review grid view.
57. Annotator view (boxes, polygons, masks, SAM, suggestions).
58. Predict view (moved run detail) and item-graph editor opened from Predict.
59. Split preview, Train model card and versions, Evaluate metrics views.
60. Navigation reshape, redirects from old routes, and removal of placeholder pages.

## 12. Open questions

1. **Curation removal: manual, by rule, or both?** Recommended: **both** — manual review by default
   (CL), plus an optional rule that may only **exclude** (reversible), never delete for good.
2. **Which blocks create a dataset version?** Recommended: **Split, and Export dataset when its
   input is live**; foundation Train freezes its ids in the model card (CL). Alternative: a "Freeze
   dataset" block before every Train.
3. **One pipeline or many per project?** Recommended: **one canvas per project, with branches** (one
   place to look, simpler staleness; branches cover experiments). Alternative: several named
   pipelines over the same data.
4. **Retraining: a loop on the canvas or re-running with more data?** Recommended: **re-run** ("Run
   from here" on Active-learning select or Train) with dotted "current model" links; the DAG stays
   acyclic. Alternative: a Loop block with a stop rule.
5. **Does the per-item inference graph stay a sub-graph?** Recommended: **yes, inside Predict**,
   stored as versioned item graphs several Predict blocks can share. Alternative: flatten item
   blocks onto the canvas.
6. **Import into an existing task: any task, or only an open one as in CL?** Recommended: **any
   task**, new items in new jobs at its end; the default stays "new task".
7. **Should human blocks (Review, Annotate) pause "Run pipeline"?** Recommended: **pause their
   downstream** until Mark done; independent branches continue. Alternative: skip them and use their
   current output.
8. **Project deletion: trash first or immediate?** Recommended: **trash, purge on empty** (CL), size
   shown. Alternative: immediate after typing the project name.
9. **Dataset versions only from jobs at stage *accepted*?** Recommended: **optional, off by
   default**; labels with provenance human, corrected or confirmed count, pre-annotations never.
10. **Keep the #142 starters as item-graph starters inside Predict?** Recommended: **yes, only there**
    (blank, one detector, small objects), never as project pipelines.
11. **Keep today's dhash groups next to CL's DINOv2 groups?** Recommended: **keep dhash** at import
    for speed and frames, **use DINOv2 groups** for splits once Duplicates has run.
12. **Ultralytics YOLO: behind activelabel's licence acceptance, or left out as in CL?**
    Recommended: **behind the acceptance**.
13. **Curation as several blocks or one?** Recommended: **several small blocks** feeding one Review
    (modular, each re-runs alone). Alternative: one Curate block with check toggles.

### 12.1 Answers (2026-12-26)

- Q1 curation: **both** (decision 17). Q3: **one canvas with branches** (decision 18). Q4 and Q5:
  adopted as recommended (decision 19). Q8: **trash first** (decision 21). Q12: **behind the
  licence acceptance** (decision 20).
- Working proposals, open to review (left to the
  architect): Q2 dataset versions from Split and from Export dataset when its input is live;
  Q6 import into any task, default "new task"; Q7 human stages pause only their downstream;
  Q9 accepted-only versions optional, off by default; Q10 the #142 starters only as item-graph
  starters inside Predict; Q11 keep dhash at import, DINOv2 groups for splits once Duplicates ran;
  Q13 several small curation blocks feeding one Review.
