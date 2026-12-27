# Vision Workflow Builder — Design (v1, draft)

> Status: **draft for review**. Prepared with AI assistance; every decision here needs human review
> before it becomes binding. Facts taken from other products cite their source in
> [01-product.md](01-product.md#sources).

## 1. What it is

A local-first research platform for computer vision where a project is **a workflow of blocks**
(slice → detect → filter → crop → classify → merge…) drawn on a canvas, and every model block in that
workflow can be **annotated, pre-annotated, trained, evaluated, versioned and exported** inside the
same tool.

It merges two existing projects by the same author (both Apache-2.0):

| Source | What we take |
|---|---|
| `karemdm/activelabel` | Training catalog and runner with resume, active-learning selection, dataset versions with group split and leak report, video frames, COCO/YOLO import/export, rule tests |
| `karemdm/continuous-learning` | Scheduler with lanes and priorities, subprocess worker protocol, model-family manifests, SAM family, foundation models (OWLv2, DINOv2, SigLIP…), few-shot/continual learning, ONNX export, honest metrics |

What is new: the **block workflow editor and engine**, SAHI-style slicing, crop-and-cascade with
re-projection to the full image, an **in-house annotator with SAM** (no CVAT/FiftyOne dependency),
a **database** for pagination at scale, a **reorderable activity queue**, and a React frontend.

## 2. Documents

| File | Content |
|---|---|
| [01-product.md](01-product.md) | Users, principles, navigation, every screen and route, UX rules |
| [02-workflow-engine.md](02-workflow-engine.md) | Block model, typed ports, block catalog, execution, re-projection, extension |
| [03-architecture.md](03-architecture.md) | Layers, storage and data model, pagination, activities queue, workers, devices, API, security |
| [04-ml.md](04-ml.md) | Annotation with SAM, pre-annotation, review, active and continual learning, training, evaluation, versioning, video, export/convert |
| [05-engineering.md](05-engineering.md) | Repository layout, code rules, tests, CI/CD, releases, dependencies, team and phases |
| [06-requirements.md](06-requirements.md) | The original requirements and where each one is answered |
| [07-block-execution.md](07-block-execution.md) | Decision: workers import the pure `workflow/` library; model block executors live in workers |
| [10-project-pipeline.md](10-project-pipeline.md) | The project as a canvas of task blocks, consolidated after three panel rounds: binding decisions 1–29, data model (dataset versions, measure set, group map, fingerprints, actions), block catalogue with reuse, release-model execution, storage, migration, code layout, licences, answered and open questions |
| [11-delivery-plan.md](11-delivery-plan.md) | Delivery plan in slices S1–S5 (S1 canvas with Import and Predict, S2 CL foundation loop), slice 1 broken into ordered backend and frontend PRs, deferred list |
| [12-ui-conventions.md](12-ui-conventions.md) | UI conventions for the pipeline: vocabulary and block names in en and pt, version names, removal ladder, run verbs, block states, density tokens, shared frontend components and layering, route map |
| [13-slice1-contracts.md](13-slice1-contracts.md) | Slice 1 contracts (A1): migration order from 0009, tables and columns with owners, what a run owns, terminal-state hook, fingerprint v1, Import and Predict scope, lazy conversion, API, error codes and live events, document and adapter shapes, shared code and rule tests, route ownership |
| [screens/home.md](screens/home.md) | Home screen spec (pipeline redesign): projects table and tiles with pipeline state and disk use, new project on one page without a template step, delete to trash with sizes and restore, storage with clear actions, project package import and export, settings sections, project-not-found page; patterns mirrored from continuous-learning and activelabel |
| [screens/project-canvas.md](screens/project-canvas.md) | Project canvas screen spec (pipeline redesign): the editor reused as the map of task blocks, palette by category, node states in words, Next chips, run block / from here / pipeline and stop, results panel with input, output and temporary-file sizes and remove buttons, Open to each stage's own screen, M2 backend needs |
| [screens/workflow-editor.md](screens/workflow-editor.md) | Workflow editor screen spec: layout per breakpoint, states, interactions, copy, accessibility, PR split |
| [screens/predict.md](screens/predict.md) | Predict (batch) screen spec: runs, partial results, cancel and resume, the result on the full image with the per-region report, exports, backend changes |
| [screens/workflow-templates.md](screens/workflow-templates.md) | **Superseded** (empty canvas with first-run cards, decision 24). Workflow templates spec: the eight templates as backend workflow documents served by a catalog route, availability of templates whose blocks are not built yet, the wizard's Template and Classes steps, saving version 1 or opening an editor draft, the editor's empty-state dialog, copy and PR split |
| [screens/stage-data.md](screens/stage-data.md) | Data stage screen (from Import): the stage screen frame shared by every stage, tasks and jobs, the items grid, import options (new or existing task, job size, annotation files), trash and delete |
| [screens/stage-curation.md](screens/stage-curation.md) | Curation stage screens: Quality, Duplicates, Outliers, Label check and Class balance findings with read-time thresholds, and the Review grid with ignore, restore, trash, delete for good and its impact preview |
| [screens/stage-annotate.md](screens/stage-annotate.md) | Annotate stage screen mirrored on the CL annotator: jobs, boxes, polygons, masks, SAM click, suggestions accepted, corrected or rejected, batch accept, provenance, geometry checks |
| [screens/stage-split.md](screens/stage-split.md) | Split stage screen from activelabel: live preview per part and class, leak report, test part = measure set, inheritance of train and val, versions and staleness |
| [screens/stage-train.md](screens/stage-train.md) | Train stage screen: type, family and kind, run config, progress, model versions and card, promote with the compare verdict, advice, licence and weights consent |
| [screens/stage-predict.md](screens/stage-predict.md) | Predict stage screen: the moved run detail, result viewer, export, chosen-items runs and pre-annotate mode, and the item-graph editor opened from the stage (folds in screens/predict.md and #65 F2/F4/F5) |
| [screens/stage-evaluate.md](screens/stage-evaluate.md) | Evaluate block screen: models measured on the measure set with a plain sentence, `n` and an interval, paired verdict, per-class table, worst images |
| [screens/stage-select-items.md](screens/stage-select-items.md) | Select items block screen: filter rules with a live preview, optional freeze as a dataset version |
| [screens/project-settings.md](screens/project-settings.md) | Project settings screen: general, classes, imported models, storage, move to trash |
| [screens/first-run.md](screens/first-run.md) | First-run cards on the empty canvas: import images, try example data, import a model to predict |
| [audit-2026-12.md](audit-2026-12.md) | Design audit of every built screen (December 2026): grade, top five changes, findings per screen with severity, design-system gaps, comparison with similar tools, issues #147–#159 |
| [audit-2026-12-second-opinion.md](audit-2026-12-second-opinion.md) | Independent second opinion on that audit: task walkthroughs for a newcomer and an expert, accessibility findings with WCAG criteria, agreement per finding, new findings and issues #164–#168 |
| [audit-2026-12-third-review.md](audit-2026-12-third-review.md) | Third review, scoped to what survives the pipeline redesign: visual system and token drift table, micro-interactions, data density at scale (grids, tables, canvas with 17 blocks), Nielsen heuristics as guidance for the #172 and #173 specs, issues #176–#181 |

## 3. Design principles

1. **The workflow is the project.** Every screen after creation works on the blocks of that workflow.
2. **Clean screens.** One primary action per screen, progressive disclosure, details in side panels.
3. **Nothing is lost by mistake.** Exclusions are reversible; deletion asks; every activity can be cancelled
   and long activities resume.
4. **A model never overwrites a person.** Suggestions are never labels until a person accepts them.
5. **Honest numbers.** Metrics always show `n` and an interval.
6. **Scale from day one.** Cursor pagination, virtualized grids, tiles for huge images, chunked video.
7. **CPU always works; GPU when present.** Device is detected, never assumed.
8. **Extensible by adding files.** A new block, model family, format or screen is a new module plus a
   manifest and a mirror test — never an edit to a central switch.

## 4. Decision log

| # | Decision | Alternatives considered | Why |
|---|---|---|---|
| D1 | Python 3.12–3.13, FastAPI backend | Keep both legacy apps | Same stack as both sources; maximum reuse |
| D2 | SQLite (WAL) via SQLAlchemy 2 + Alembic, server as the only writer; blobs on disk | JSON files (sources); PostgreSQL in v1 | Pagination, filters and counts over millions of rows; one DB keeps the test matrix small |
| D3 | React 19 + TypeScript + Vite; React Router, TanStack Query, React Flow, Konva | Vanilla JS (sources) | Graph editor and annotator state are too complex for vanilla JS |
| D4 | Heavy compute in subprocess workers; server never imports torch | In-process | Cancel, crash isolation, CPU/GPU lanes (proven in both sources) |
| D5 | Workflow stays editable after creation, with versions | Fixed at creation | Pipelines evolve; annotations stay tied to the version they were made on |
| D6 | Fast required PR CI + slow nightly CI; auto-merge with rebase | Merge red | Agents don't wait; `main` stays green |
| D7 | Real vertical slices, not a mocked app; mocks only in frontend tests | Full mock first | A mock UI would be rebuilt; slices validate the whole stack early |
| D8 | Expert test rounds start once the skeleton is navigable (end of phase 3) | From day one | Avoid reviewing screens that will change |
| D9 | Sidebar by work stages (Overview, Workflow, Data, Label, Train, Results, Models, Deploy) | 14 items in 4 groups | UX review: near-synonyms confused newcomers |
| D10 | First-class REGION and GROUP entities; cascade labels attach to parent regions; edits mark children stale | Labels keyed by block only | Technical review: cascades and group split need stable anchors |
| D11 | One long-lived runner per activity orchestrates the DAG; Merkle cache keys; typed empty values for skipped gates | Per-call grouping by device | Technical review: data-dependent gates break per-call grouping |
| D12 | Family manifests declare ML env, licence and resume level; permissive defaults; copyleft/non-commercial by opt-in | One env for everything | Conflicting pins; public repo must show licence terms |
| D13 | Data organised as Project → Task → Job (annotation jobs of 50 images / 50 frames, stage and state, optional assignee) | Flat item list | Owner request; CVAT-style review flow and team split |
| D14 | The processing queue is called **Activities**; "job" means only an annotation job | "Jobs" for both | Avoid ambiguity |

## 5. Reviews

Draft v0 was reviewed by two panels (architecture/CV/ML/MLOps/security; UX/UI/QA with newcomer and
expert personas). Their findings were applied in this version; decisions D9–D12 come from them.
Requirement traceability: [06-requirements.md](06-requirements.md).
