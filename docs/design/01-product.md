# 01 — Product: users, navigation and screens

## 1. Users

| Persona | Needs | Design answer |
|---|---|---|
| Newcomer (never used a CV tool) | Understand what to do next | Sample project, template cards, stage stepper with a "next step" card, plain-language results |
| Annotator | Label fast for hours | Keyboard-first annotator, SAM clicks, queue of next items, no page reloads |
| Data scientist / CV researcher | Compose pipelines, compare models | Block editor, test on a sample, metrics with intervals, run comparison |
| ML engineer / MLOps | Reproduce, version, export | Immutable dataset/model/workflow versions, lineage, ONNX export with parity check, CLI |

## 2. Navigation

The sidebar follows the **stages of the work**, in the order the user meets them. Two levels at most;
second-level entries are tabs inside the page, not more sidebar rows.

| Sidebar item | Tabs | Replaces (draft v0) |
|---|---|---|
| Overview | — | Overview |
| Workflow | Editor · Versions · Test on a sample | Workflow |
| Data | Tasks · Items · Import · Data quality | Data, Curation |
| Label | Jobs · Review suggestions · Next to label | Annotate, Review, active learning |
| Train | Runs · Dataset versions | Train, Datasets |
| Results | Metrics · Errors · Compare | Evaluate |
| Models | Versions · Import weights | Models |
| Deploy | Predict (batch) · Export | Run, Export |
| Project settings | — | — |

- **Top bar**: project switcher, search, **Activity** (badge), app menu (theme, language, help,
  App settings, System health). On tablets/phones theme/language/help fold into the app menu.
  The project switcher's accessible name includes the open project ("Switch project (current: {name})"); a
  skeleton stands in for the name while it loads (the id only if loading fails), and a name cut by the
  ellipsis shows in full in a tooltip.
- **Phones**: bottom bar with 4 items — Overview · Data · Activity · More. Review (swipe accept /
  reject) and Activity (cancel; reorder via "Move" menu) work fully; the block editor and the
  annotator show "Open on a larger screen to edit" with a read-only preview.

```mermaid
flowchart LR
  Home[Projects] --> Wizard[New project] --> Overview
  Overview --> WF[Workflow] --> Data --> Label --> Train --> Results --> Models --> Deploy
  Activity[[Activity — every screen]]
```

### 2.1 Answer to requirement 43 (where the block canvas lives)

Agreed order: **create → data → label → train → results → models → deploy**, with two changes from the
reviews:

1. The wizard shows **template cards with a mini diagram** and a read-only preview of the chosen
   workflow, with "Open editor" for those who want to customise now. A full editor inside a wizard is
   too heavy (tablet) and scares newcomers. The editor is always available under *Workflow*.
2. Editing a workflow that already has labels creates a **new workflow version** after an **impact
   preview** (section 3.4). Nothing is deleted silently.

## 3. Screens and routes

Every view state that matters (tab, filters, sort, page cursor, selected item, canvas zoom) lives in
the URL, so **refresh restores the screen** and **Back returns to the same place**. Dialogs that
matter (import, new dataset version, save workflow version) have their own route.

| Route | Screen | Primary action |
|---|---|---|
| `/setup` | First launch: language, theme, storage folder, device check | Start |
| `/` | Projects (empty: "Start from a template" · "Open sample project") | New project |
| `/projects/new?step=basics\|template\|classes\|review` | Wizard | Create project |
| `/p/:pid` | Overview: stage stepper (not started / in progress / done / stale), next-step card, 3 stats | Next step |
| `/p/:pid/workflow[/versions\|/test]` | Workflow editor, versions (graph diff), test on a sample | Save version |
| `/p/:pid/data` | Tasks: paginated list (name, source, items, jobs done / total, stage) | Import |
| `/p/:pid/data/tasks/:taskId` | Task detail: items and its jobs (stage, state, assignee, progress) | Open job |
| `/p/:pid/data/items` | Items: virtualized grid/table, filters (task, job, status, class, split, tag, block, source video) | Import |
| `/p/:pid/data/import?step=source\|settings\|confirm` | Import with live preview (frames kept/dropped, 6 samples, time and disk estimate) | Import |
| `/p/:pid/data/items/:itemId` | Item detail (labels per block, history) | Annotate |
| `/p/:pid/data/videos/:videoId` | Video detail: timeline of kept/dropped frames, restore | — |
| `/p/:pid/data/quality` | Duplicates, label checks, similarity map | — |
| `/p/:pid/label/jobs?stage=&state=&assignee=` | Jobs queue (mine / all), paginated | Open next job |
| `/p/:pid/label/jobs/:jobId?item=&block=&from=` | Annotator inside a job: previous/next item, job progress; Esc/Back returns to `from` | Save & next |
| `/p/:pid/label/review?block=&cursor=` | Review suggestions; "Fix and accept" returns to the same cursor | Accept |
| `/p/:pid/label/next?block=` | Next to label (active learning batch) | Start labelling |
| `/p/:pid/train[/runs/:runId\|/datasets[/:dsId]]` | Runs, live curves, dataset versions and leak report | Start training |
| `/p/:pid/results?block=` | Headline in plain words + metrics (expander) + error browser + compare | Evaluate |
| `/p/:pid/models[/:modelId]` | Versions per block, stale badge, import weights | Make current |
| `/p/:pid/deploy/predict` | Batch prediction; full-image result + report per region | Predict |
| `/p/:pid/deploy/export?tab=dataset\|model\|workflow\|archive` | Export with "what will be lost" note and parity check for models | Export |
| `/p/:pid/settings` | Classes, metadata, archive, danger zone | Save |
| `/activity` | Activity full page with history | — |
| `/settings[/health]` | App settings; System health (devices, downloads, disk, versions) | — |
| `*` | 404 and "project not found / archived" pages | Go to projects |

### 3.1 Wizard

`Basics` (name, description) → `Template` (8 cards: mini diagram, one sentence, example output; "Not
sure? Pick *Detect objects*") → `Classes` (one class list **per model block** of the template, e.g.
detector: vehicle, person; classifier: car, truck, bus) → `Review` (summary, "you can change all of
this later"). The draft is kept in local storage; leaving asks to keep or discard.

### 3.2 Pre-annotation entry points

"Pre-annotate" button on **Data** and **Label › Review suggestions** opens a dialog: block, model
(trained / foundation / few-shot), scope (selection, filter, all unlabelled), threshold. It warns
when a model must be downloaded (size, licence). Review shows a progress strip while the activity runs and
which model produced each suggestion.

### 3.3 Tasks and jobs (CVAT-style)

- **Task** = one batch of data brought in by one import (a folder, an upload, one video). It has a
  name, source, creation date and its items.
- **Job** = a slice of a task for annotation and review: **50 images**, or **50 frames** of a video
  (after frame extraction), editable when the task is created. Stage **annotation → validation →
  accepted**; state **new · in progress · completed · rejected**; optional **assignee** (a name, no
  login in this version).
- Finishing a job sends it to validation; the reviewer accepts it or rejects it with a comment (it
  returns to annotation). Pre-annotation suggestions are reviewed inside the job.
- Dataset versions are built from tasks/jobs — by default only **accepted** jobs.
- 50 is the default because short jobs give frequent review, quick feedback and easy split among
  people; frames are counted after extraction (1 frame per second by default, so 50 frames ≈ 50 s
  of video).

### 3.4 Saving a new workflow version (impact preview)

The dialog lists: blocks unchanged (labels kept), blocks changed (derived crops recomputed on demand,
dependent labels marked **stale**, not deleted), blocks removed or classes renamed/removed (explicit
choice: migrate to another class · archive · discard), models and dataset versions that become
**stale**. A graph diff highlights changes. The workflow draft autosaves ("Draft saved 10:42").

## 4. Activities (processing queue) — requirements 26 and 39

- Drawer from every screen; full page at `/activity`. Sections **Running**, **Waiting**, **Done**
  (paginated) and **Interrupted**.
- Each activity: name in plain words, project, block, queue shown as "GPU queue" / "CPU queue", progress,
  ETA, Cancel. Finished activities link to the result; failed ones show **Retry** and **Copy details**.
- **Drag-and-drop reorder of waiting activities** within their queue; keyboard/menu alternative
  ("Move up / down / to top"). Activities that depend on another one are shown locked after it. Dragging
  across queues is refused with an explanation.
- Cancel asks for confirmation only for long activities (training, batch predict) and says what happens to
  partial results (kept and resumable for batch predict; last checkpoint kept for training).
- **Interrupted** (crash, reboot): on next launch a banner and an Activity row "Interrupted at epoch
  37 — Resume · Discard". Never auto-resume. If the last checkpoint is corrupt, offer the previous one.
- Notifications: toast when an activity ends; optional system notification.

## 5. Global states

| State | Behaviour |
|---|---|
| No GPU | One-time banner; CPU presets selected; GPU-only options disabled with the reason |
| Model download needed | Size, licence, progress in Activity, offline message, retry |
| Server disconnected | Persistent top banner, read-only mode, retry every 5 s, reads resume automatically |
| Out of memory | Translated: "Not enough memory — reduce batch size or image size" with a one-click retry |
| Low disk | Warning before activities that need space; Clear cache action |
| Archive from a newer/older version | Explained refusal or migration offer |
| Empty / loading / error | One pattern each (icon + sentence + one action), skeletons for loading |

## 6. UX rules (enforced by rule tests where possible)

- One primary button per region; dialogs: Cancel first, primary last; Esc closes; focus returns.
- Every count is a link to the filtered view.
- One word per concept in each language (glossary, tested). Jargon (mAP, IoU, NMS, SAHI, active
  learning) gets a tooltip and a glossary link on first use.
- Results speak plainly first ("Finds 87 % of cars; 6 % of detections are wrong"), with `n`, an
  interval and warning chips (small validation set, leaks); metrics in an expander.
- Errors are codes translated by the UI; never a bare "HTTP 500", never a file path.
- Status uses icon + word, never colour alone. WCAG 2.2 AA in both themes; high-contrast option;
  `prefers-reduced-motion`; colour-blind-safe class colours with patterns on overlays.
- Light/dark from tokens only; English/Portuguese with parity test; ICU plurals; locale numbers.
- Responsive from 320 px; touch targets 44 px (requirement 37).
- Block editor keyboard alternative: select a port, pick the target from a list; the graph is also
  readable as a list for screen readers.
- Shortcuts use physical keys, listed under `?`, remappable.
- Lists over 100 items are paginated (cursor) and virtualized.
- Danger zone: archive first; deleting requires typing the project name and lists what is lost.

## 7. Patterns adopted from commercial products

| Pattern | Seen in |
|---|---|
| Drag-to-connect blocks with compatibility checks | Roboflow Workflows, NVIDIA Graph Composer |
| Image Slicer + Detections Stitch; Dynamic Crop; class replacement from a second-stage classifier | Roboflow Workflows |
| Draft vs saved version of a workflow | Roboflow Workflows |
| SAM: left click positive, right click negative, re-run per click, mask→polygon with point budget | CVAT |
| Review: Accept · Fix and accept · Reject; bulk accept | Label Studio |
| Active-learning queue, least confident first (free here; Enterprise-only there) | Label Studio |
| Chunk preloading for big video/image tasks | CVAT |
| Attributes, occluded/difficult flags, lock/hide object, copy previous frame | CVAT |

Pain points to avoid: slow UI with many objects per image, slow video auto-annotation, unpaginated
lists (CVAT issues #3875, #4915, #4476).

## Sources

- Roboflow Workflows blocks: https://docs.roboflow.com/workflows/blocks
- Roboflow build guide: https://docs.roboflow.com/workflows/build/build-a-workflow
- CVAT AI tools: https://docs.cvat.ai/docs/annotation/auto-annotation/ai-tools/
- Label Studio predictions and active learning: https://labelstud.io/guide/predictions ,
  https://docs.humansignal.com/guide/active_learning
- CVAT issues: https://github.com/cvat-ai/cvat/issues/3875 , /4915 , /4476
