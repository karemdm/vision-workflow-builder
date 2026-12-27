# Screen spec — Workflow templates (New project wizard and the editor's empty state)

> **Superseded (2026-12-26).** The wizard's template step and the editor's template dialog are retired: a new
> project opens on an empty canvas with first-run cards ([first-run.md](first-run.md), decision 24 of
> [10-project-pipeline.md](../10-project-pipeline.md)). The #142 templates survive only as item-graph starters
> inside Predict (10 §8). This spec is kept for history.

Status: **draft for review** (issue #66). Prepared with AI assistance; every decision here needs human
review before it becomes binding. It refines [01-product.md](../01-product.md) §2.1 and §3.1 (the wizard's
Template step: cards with a mini diagram, one sentence, an example output, "Not sure? Pick *Detect
objects*"), [02-workflow-engine.md](../02-workflow-engine.md) §3.1 (the eight templates) and
[workflow-editor.md](workflow-editor.md) §3.1 (the editor's empty state offers the same cards, and "whether
the new-project wizard saves version 1 itself when the template is valid is decided with #66"). The model
chooser and the class mapping of Detect are in [model-picker.md](model-picker.md) and are reused, not
repeated. Field anatomy, dialogs, toasts, focus and the common checklist follow workflow-editor.md.

Routes: `/projects/new?step=basics|template|classes|review` (the wizard, unchanged) and
`/p/:pid/workflow?dialog=template` (the editor's template dialog, workflow-editor §4.7).

## 1. What exists today (backend and frontend)

Read from the code on `main` (2026-12-26). The spec builds on this and names every change it needs in §12.

| Piece | Today |
|---|---|
| Wizard | `frontend/src/projects/`: four steps Basics → Template → Classes → Review (`useWizard.ts`, step in `?step=`), draft in local storage (`wizardDraft.ts`, key `vwb.projectDraft`), leave guard. **Create** calls `POST /projects`, then `PUT …/classes` (`useCreateProject.ts`, stages `project` / `classes`, a retry repeats only what failed), then opens `/p/:pid`. |
| Template step | `TemplateStep.tsx` + `TemplateCard.tsx`: eight cards as one radio group (visually hidden radio, the card is its label), a "Recommended" badge on Detect, a mini diagram (`<ol>` of block names with chevrons) and "summary + example output". Nothing is preselected; Next works with no choice. |
| Template data | `templates.ts`: the eight ids (`classify`, `detect`, `smallObjects`, `cascade`, `conditionalSegment`, `zeroShot`, `semantic`, `blank`), and per id a **hard-coded list of block kinds** for the diagram. There is no workflow document behind a template. |
| What the choice does | Nothing on the server. The chosen id is kept in the browser (`projectMeta.ts`, `vwb.project.<id>.meta`); the copy says "The workflow is applied when the workflow editor arrives" (`wizard.template.notSure`, `wizard.review.templateLater`). |
| Classes step | One project class list (optional), "until the workflow editor adds a list per model block". |
| Editor empty state | `WorkflowEditorPage.tsx` answers `workflow_version_not_found` with `empty.pending` ("Creating its first version in the editor is not available yet."). The template dialog and the blank canvas of workflow-editor §3.1 land with #63c. `workflow/graphEdit.ts` `needsLayout()` (with the dagre layout of `graph/tidyLayout.ts`) already lays out a document whose nodes have no saved position ("a template, or one made outside the editor"). |
| Editor local draft | `workflowDraft.ts`: `vwb.workflowDraft.<projectId>` = `{format 1, base: number \| null, savedAt, document}`; `base: null` is the "no version yet" draft of workflow-editor §3.1 step 2. |
| Workflow document | Schema version 1 (`workflow/serialization.py`): `{schema_version, nodes: [{id, block: "type@version", params, class_set, ui}], edges: [{id, source: {node, port}, target: {node, port}}]}`. `ui` (position, label) never affects results. |
| Save version | `POST /api/v1/projects/{pid}/workflow/versions` `{document, note?, base_number?}`: 201 new version, 200 when equal to the latest, `409 workflow_version_conflict`, **`422 workflow_invalid` with the issues** (every issue blocks saving, workflow-editor §13 Q2). `POST …/workflow/validate` returns the same issues without saving. |
| Block catalog | `GET /api/v1/blocks` (`web/api/blocks.py`): ref, category, ports (kind, required, multiple), params schema, `class_slot`, `max_per_workflow`, `name_key`/`help_key`. Built-in today (`workflow/blocks/__init__.py`, `frontend/tests/fixtures/builtin-blocks.json`): `input@1`, `slice@1`, `detect@1`, `stitch@1`, `crop@1`, `attach_labels@1`, `class_filter@1`, `score_size_filter@1`, `nms@1`, `condition@1`, `output@1`. |
| Blocks not built yet | Classify, Instance segmentation and Semantic segmentation (#59, Classify in progress), Zero-shot detect (#60), SAM refine (#61). `output@1` accepts `image`, `detections`, `instances`: **no `classifications` and no `semantic_mask` input** yet. |
| Setup rules that a fresh template breaks | `detect@1` without `model_id` → `workflow_block_rule` rule `model_required`; a model slot with no class set → `workflow_empty_class_set`; `condition@1` and `class_filter@1` with no classes → rule `classes_required`; a Detect whose model is unknown → `workflow_model_not_found`; a class set longer than the model's classes → `workflow_class_set_too_long` (`workflow/model_checks.py`). |
| Models | Workspace-wide, not per project (`GET /api/v1/models`, paged, `q` search). A new project can use any model already imported. |

## 2. Goals and users

**Goal**: a new project starts with a workflow that fits the task (classify, detect, small objects,
cascade, gated segmentation, zero-shot + SAM, semantic, blank), saved as **version 1** when it is complete,
so the next screens (Data, Label, Predict) work at once; the same templates start the workflow of a project
that has none, from the editor.

| User | Need | Design answer |
|---|---|---|
| Newcomer | Not a blank canvas; understand what each template does before choosing | Cards with a mini diagram drawn from the real document, one sentence and an example output; "Not sure? Pick *Detect objects*"; templates that cannot run yet say why |
| CV engineer | Small objects or a cascade without wiring ten edges | Slice → Detect → Stitch and Detect → Crop → Classify → Attach labels arrive wired, with sensible params (tile 640, overlap 0.2; crop pad 10 %) |
| Data scientist | The classes of each model block, and a model already imported | Classes step shows a model choice per model block (optional) and fills the class set from it; one project class list |
| Keyboard / screen-reader user | Same power | One radio group; unavailable templates announced as unavailable with the reason; the diagram is a list read in order |

Not goals of #66: importing a workflow file, user-made templates ("Save as template"), templates with
trained or foundation models preselected, a full editor inside the wizard (01-product §2.1), video-only
templates (tracking is catalog phase 2).

## 3. Patterns from other tools (adapted, not copied)

| Tool | What it does | What we take / avoid |
|---|---|---|
| Roboflow Workflows ([create a workflow](https://docs.roboflow.com/workflows/create-a-workflow)) | A new workflow starts from a gallery of templates (detection, SAHI-style small objects, two-stage crop and classify…) or from scratch; the template opens in the editor | Take: templates are real workflows that open on the canvas, small-objects and two-stage cascades among them. Avoid: a long gallery; we keep eight cards |
| Label Studio ([templates](https://labelstud.io/templates)) | Project setup offers labeling templates grouped by task (classification, object detection, semantic segmentation…), each with a preview, plus "Custom template" | Take: one card per task with a preview, and a blank option last. Avoid: exposing the underlying config (XML there, JSON here) on the card |
| Azure Custom Vision ([build a classifier](https://learn.microsoft.com/azure/ai-services/custom-vision-service/getting-started-build-a-classifier)) | Creating a project asks for the project type (classification or object detection) up front, in plain words | Take: the task choice is the second question of creation, worded as the result the person wants ("Detect objects"), not as block names |
| n8n ([workflow templates](https://n8n.io/workflows/)) | A template is imported as a workflow; nodes that need credentials are marked until set up | Take: a template may arrive incomplete; what is left (here: choose a model) is listed, never hidden. Avoid: saving a workflow that cannot run (our saves refuse issues) |

## 4. Where the templates live: backend catalog

**Proposal: the templates are workflow documents in the backend's pure `workflow/` library, served by a
catalog route; the frontend keeps only the words.** One source for the wizard, the editor's empty state and
any later API or CLI ("create a project from a template").

Why the backend and not `frontend/src/projects/templates.ts`:

1. **A template is a workflow document**, pinned to block refs (`detect@1`). The server owns the block
   registry and the validator, so a Python test can prove that every template parses and, once its blocks
   exist, has no issue other than the setup rules of §1 (§12 B1). A frontend copy would drift from the
   block versions with nothing to catch it.
2. **Availability is a fact of the registry.** "Can this template be used here?" = are all its blocks
   registered. Blocks are added by dropping a module (design principle 8; #59, #60, #61, later plugins), so
   the answer must come from the running server, not from a frontend list edited by hand.
3. **Extensible by adding files**: a new template is one JSON file plus its en/pt strings, like a block is a
   module plus its strings. No central switch to edit.
4. Same pattern as `GET /blocks`: the server sends ids and i18n keys; the frontend owns the en/pt text
   (keys under `wizard.templates.<id>.*`, as today).

Cost: one small read-only route and a fetch in the wizard (cached by TanStack Query for the session;
templates change only with a server release). The frontend's hard-coded `TEMPLATE_BLOCKS` goes away; the
mini diagram is drawn from the document (§6.2).

## 5. The eight templates

Node ids are fixed, readable names (they show in issues and the trace). Params not listed keep the block's
default. `ui` is empty: the editor lays them out with Tidy up (`needsLayout`). "Setup" = what the person
still has to give before version 1 can be saved.

| # | Id | Document (edges in words) | Blocks needed (status) | Setup |
|---|---|---|---|---|
| 1 | `classify` | `input` → `classify` (image) → `output` (classifications) | `classify@1` (#59, in progress); `output` must accept `classifications` (§12 B3) | Classify model and classes (when #59 defines its model slot) |
| 2 | `detect` | `input` → `detect` (image) → `output` (detections); `input` → `output` (image) | all built | Detect model; class set |
| 3 | `smallObjects` | `input` → `slice` (tile 640, overlap 0.2) → `detect` (tiles; image from `input`) → `stitch` (detections; tiles from `slice`) → `output` | all built | Detect model; class set |
| 4 | `cascade` | `input` → `detect` → `crop` (pad 0.1; image from `input`) → `classify` (crops) → `attach_labels` (classifications; detections from `detect`) → `output` (detections) | `classify@1` (#59) | Detect and Classify models; both class sets |
| 5 | `conditionalSegment` (pt and issue: gated segmentation) | `input` → `detect` → `condition` (min count 1) → `instance_segment` (`when` = condition signal; image from `input`) → `output` (instances; detections from `detect`) | `instance_segment@1` (#59) | Detect model and class set; the class that turns segmentation on; segmentation model |
| 6 | `zeroShot` | `input` → `zero_shot_detect` → `sam_refine` (detections; image from `input`) → `output` (instances) | `zero_shot_detect@1` (#60), `sam_refine@1` (#61) | Text prompts (classes) of Zero-shot detect; SAM family (defaults when #61 defines them) |
| 7 | `semantic` | `input` → `semantic_segment` → `output` (semantic mask) | `semantic_segment@1` (#59); `output` must accept `semantic_mask` (§12 B3) | Segmentation model and classes |
| 8 | `blank` | `input` → `output` (image) | all built | none: always valid, saved as version 1 (same as the editor's "Start with a blank canvas", workflow-editor §3.1) |

Today **three** templates can be used (Detect objects, Small objects, Blank canvas). The ports and params of
blocks not built yet follow 02-workflow-engine §2–§3 and are fixed by their issues; the template file is
written in the PR of the block (or right after it), never before, so the registry test always passes.

## 6. Layout

### 6.1 Desktop (≥ 1024 px): Template step

The step keeps today's grid (`template-grid`, cards of equal height, 3 columns at ≥ 1280 px, 2 below) and
its order (§5). New: the availability line under the legend and the state of unavailable cards.

```
 Pick a template
 Not sure? Pick “Detect objects”.
 3 of 8 templates can be used now; the others need blocks that are still being built.

 ┌──────────────────────────────┐ ┌──────────────────────────────┐ ┌──────────────────────────────┐
 │ ○ Classify whole images      │ │ ● Detect objects [Recommended]│ │ ○ Small objects              │
 │   [Coming soon]              │ │                              │ │                              │
 │ Image › Classify › Output    │ │ Image › Detect › Output      │ │ Image › Slice › Detect ›     │
 │ Gives each image one label.  │ │ Finds objects and draws a    │ │ Stitch › Output              │
 │ Needs the Classify block,    │ │ box around each. Example     │ │ Cuts large images into tiles,│
 │ which is not available yet.  │ │ output: boxes around every…  │ │ …                            │
 └──────────────────────────────┘ └──────────────────────────────┘ └──────────────────────────────┘
   (muted text, no hover lift)      (selected: --bg-selected, 2 px --accent border)
```

- **Unavailable card** (proposal, Q2): stays in its place, radio disabled, text in `--text-muted`, a
  neutral "Coming soon" badge and one reason line naming the missing blocks by their display names
  ("Needs the Classify block, which is not available yet."; two blocks: "Needs the Zero-shot detect and SAM
  refine blocks…"). No hover lift, no pointer cursor. It becomes a normal card by itself when the server
  registers the block (no frontend release).
- **Recommended** stays on Detect objects; if Detect were ever unavailable the badge moves to nothing (never
  to an unavailable card).
- Under the grid, only when a template is selected: a one-line "What happens on Create" note (§7.3), e.g.
  "Version 1 is saved when you choose a model for the Detect block in the next step; otherwise the
  workflow opens in the editor for you to finish."

### 6.2 Mini diagram from the document

The diagram is the template's nodes in **topological order** (ties by the order of `nodes` in the file),
each named by the block's `name_key` from the block catalog (for blocks not built yet, by a fallback key
`wizard.blocks.<type>` already in the locales). A node with more than one input is still one item: the
diagram shows the main path, the editor shows the real graph. Cascade reads "Image › Detect › Crop ›
Classify › Attach labels › Output" (as today). Blank shows "Image › Output" (today "Empty canvas"; changed
because the document now really has those two blocks).

### 6.3 Classes step with model blocks

When the chosen template has model blocks (`class_slot: true`) the step title becomes "Classes and models"
(`wizard.classes.titleWithModels`); otherwise it stays "List your classes".

```
 Classes and models
 The classes of this project, then which model each model block runs. Both are optional now.

 Project classes                      [ vehicle   ] [×]
                                      [ person    ] [×]
                                      [+ Add class]

 ┌ Detect block ─────────────────────────────────────────────────────────────────┐
 │ Model   [ Choose later ▾ ]   (combobox of model-picker.md §4, workspace models) │
 │ When a model is chosen: its classes → project classes (mapping table,          │
 │ model-picker §5.3; filled by name, "Create missing classes" adds to the list)  │
 │ Without a model: the block will use every project class, in this order.        │
 └────────────────────────────────────────────────────────────────────────────────┘
```

- One section per model block of the template, titled with the block's display name ("Detect block",
  "Classify block"); for the cascade both appear in graph order.
- The model combobox and the mapping table are the components of model-picker.md (`ModelSlot`, mapping
  table), reused as is; "Not used" rows are allowed (model-picker §13 Q1 = yes). The wizard has no undo; the
  mapping is plain draft state.
- **Choose later** is the first option and the default. No imported model: the combobox shows its empty
  state with "Import a model" opening Models in a new tab (the draft is kept).
- Gated segmentation adds, under the Detect section, "Run segmentation when this class is found" (a select
  of the Detect classes) for the Condition block. Zero-shot adds its prompts field when #60 defines it. These
  setup fields come from a small `setup` list in the template file (§12 B1), not from code per template.
- Switching template on step 2 keeps the project class list; model choices of blocks that no longer exist
  are dropped (a note says so once: "Model choices of the previous template were cleared.").

### 6.4 Review step

The "Template" row shows the name and, below it, the outcome: "Version 1 will be saved." or "Opens in the
workflow editor to finish: choose a model for the Detect block." (one line per setup item left). The old
"(applied when the workflow editor arrives)" goes away.

### 6.5 Editor empty state (workflow-editor §3.1)

The dialog `?dialog=template` lists the same cards from the same catalog with the same availability (no
"Recommended" difference, same reason lines). **Use template** puts the document on the canvas as the
unsaved no-version draft (Tidy up applied); its setup issues show in the issues list as today. The wizard
and the editor share `TemplatePicker` (the grid + legend + availability line) so they cannot diverge.

### 6.6 Tablet (640–1023 px)

Grid of 2 columns; the reason line wraps under the badge. Classes and models: sections stack, the mapping
table scrolls horizontally inside its section only when narrower than 560 px (model-picker §4.2).

### 6.7 Phone (≤ 639 px)

One column; each card is full width with the diagram wrapping. The wizard works fully on a phone (it is a
form); the model combobox opens as a full-screen list (model-picker §4.3). The editor's template dialog
does not exist on phone, because the editor is a read-only list there (workflow-editor §2.3): the empty
state says "Open this project on a larger screen to start its workflow, or create it again from a template."

## 7. Interactions

### 7.1 Choose a template

Click, tap or arrow keys select (native radio group). A disabled card cannot be selected. Next with no
selection shows the field error "Pick a template. Blank canvas starts with no blocks." and stays (proposal,
Q4). A restored draft whose template is now unavailable (older server, or a block removed) loses the
choice and the step shows "The template you chose before cannot be used now. Pick another one." once.

### 7.2 Classes and models

As §6.3. Choosing a model fills the block's class set by name (model-picker §5.4); a model class without a
project class offers "Create missing classes" (adds rows to the list above, nothing is sent until Create).
Without a model the class set is the whole project list, which the server accepts (the count check needs a
model) but the `model_required` rule does not.

### 7.3 Create: project, classes, then version 1 or an editor draft

Client-orchestrated, extending today's stages (`project`, `classes`) with **`workflow`**:

1. `POST /projects` (skipped when an earlier try created it), then `PUT …/classes` (as today; its answer
   gives the class ids).
2. Build the document from the template: fill each model block's `class_set` with the mapped class ids (or
   every class id in list order, without a model) and `model_id`; fill setup fields (Condition classes).
   Blank needs nothing.
3. `POST …/workflow/validate`. **No issue** → `POST …/workflow/versions` with `base_number` absent and the
   note "Created from the template “{name}”" → toast "Project created with version 1 of its workflow." →
   open `/p/:pid` (Overview), as today.
4. **Only setup issues** (§1 list) → nothing is saved on the server; the document is written as the editor's
   local draft with `base: null` (`vwb.workflowDraft.<pid>`) → open `/p/:pid/workflow` with the toast
   "Project created. Finish the workflow, then save version 1." The editor shows the draft and its issues
   (workflow-editor §3.1 step 3, §3.7).
5. **Any other issue or a failed save** (a bug in a template, a server error) → the project and classes stay
   created; Review shows the error with **Try again** (repeats from step 2 only) and **Open the editor**
   (writes the draft as in step 4 and goes there). `409 workflow_version_conflict` (another tab saved first)
   → skip the save and open the project: it already has a workflow.

This keeps every saved version runnable (workflow-editor §13 Q2) and meets the issue's "creates the project
with that workflow saved" whenever the template is complete; Q1 asks whether the draft path of step 4 is
acceptable for the rest.

### 7.4 Leave and restore

The wizard draft gains `models: {[nodeId]: {modelId, classMap}}` and `setup: {[nodeId]: {...}}`, read
defensively like the rest (`draftFrom`). The leave guard is unchanged. The project meta in the browser
(`projectMeta.ts`) keeps the template id so Overview can say "Started from Detect objects"; nothing else
reads it.

## 8. States

| State | Template step | Classes and models | Editor dialog |
|---|---|---|---|
| Catalog loading | 8 skeleton cards (`--bg-surface-2`), Next disabled | — | skeleton cards |
| Catalog error | inline "Could not load the templates." **Try again**; Next disabled; Back works | — | same, inside the dialog |
| Some unavailable | availability line + disabled cards (§6.1) | — | same |
| All available | no availability line | — | same |
| No models imported | — | combobox empty state, "Import a model" link; Choose later still works | — |
| Models load error | — | "Could not load the models." **Try again**; Choose later still works | — |
| Creating | Create button "Creating…" disabled (today) | — | — |
| Created, version saved | toast, Overview | — | — |
| Created, draft | toast, editor with issues | — | — |
| Created, workflow failed | Review error with Try again / Open the editor | — | — |

## 9. Keyboard and screen reader

- The grid is a `fieldset` with a `legend` ("Not sure? Pick …"), the availability line linked with
  `aria-describedby` on the fieldset. Arrows move between enabled radios (native); a disabled radio is
  skipped by arrows but announced in browse mode as "unavailable" with its description (summary + reason),
  so screen-reader users learn that it exists and why.
- Each card's radio is described by summary, example and, when unavailable, the reason
  (`aria-describedby` on two ids). The badge text ("Coming soon", "Recommended") is real text, not colour.
- The diagram is an `<ol>` labelled "Blocks of this template", chevrons `aria-hidden` (as today).
- Model sections are `section`s with headings (h3); the combobox and the mapping table keep their ARIA from
  model-picker §7.
- After Create, focus lands on the page heading of Overview or on the editor's issues summary when the draft
  path was taken; the toast is polite.
- Contrast: muted text of unavailable cards still meets 4.5:1 (`--text-muted` on `--bg-surface`); reduced
  motion: no card lift animation.

## 10. Copy (en / pt)

pt keeps English technical terms (workflow, SAHI, zero-shot, SAM, crop, tile) and says "bloco". Keys live
under `wizard.*` (and `workflowEditor.templateDialog.*` for the editor) in
`frontend/src/i18n/locales/{en,pt}.json`; ICU plurals. Existing template names, summaries and examples
stay. pt says "template" for a template (Q6); "modelo" means only the ML model.

| Key (suffix) | en | pt |
|---|---|---|
| `template.notSure` | Not sure? Pick “{name}”. | Em dúvida? Escolha “{name}”. |
| `template.available` | {available} of {total} templates can be used now; the others need blocks that are still being built. | {available} de {total} templates podem ser usados agora; os outros precisam de blocos que ainda estão sendo feitos. |
| `template.comingSoon` | Coming soon | Em breve |
| `template.needsBlocks` | Needs the {blocks} {count, plural, one {block} other {blocks}}, which {count, plural, one {is} other {are}} not available yet. | Precisa {count, plural, one {do bloco} other {dos blocos}} {blocks}, que ainda não {count, plural, one {está disponível} other {estão disponíveis}}. |
| `template.loadError` | Could not load the templates. | Não foi possível carregar os templates. |
| `template.pickOne` | Pick a template. Blank canvas starts with no blocks. | Escolha um template. A tela em branco começa sem blocos. |
| `template.unavailableNow` | The template you chose before cannot be used now. Pick another one. | O template que você escolheu antes não pode ser usado agora. Escolha outro. |
| `template.outcomeSaved` | Version 1 of the workflow is saved when you create the project. | A versão 1 do workflow é salva quando você cria o projeto. |
| `template.outcomeSetup` | Version 1 is saved when you choose a model for each model block in the next step; otherwise the workflow opens in the editor for you to finish. | A versão 1 é salva quando você escolhe um modelo para cada bloco de modelo no próximo passo; senão o workflow abre no editor para você terminar. |
| `blocks.canvas` → `blocks.blankPath` | Image › Output (diagram of Blank) | Imagem › Saída |
| `classes.titleWithModels` | Classes and models | Classes e modelos |
| `classes.hintWithModels` | The classes of this project, then which model each model block runs. Both are optional now. | As classes deste projeto e o modelo que cada bloco de modelo roda. Os dois são opcionais agora. |
| `classes.blockSection` | {block} block | Bloco {block} |
| `classes.chooseLater` | Choose later | Escolher depois |
| `classes.allClasses` | Without a model, the block will use every project class, in this order. | Sem modelo, o bloco usa todas as classes do projeto, nesta ordem. |
| `classes.gateClass` | Run segmentation when this class is found | Rodar a segmentação quando esta classe for encontrada |
| `classes.modelsCleared` | Model choices of the previous template were cleared. | As escolhas de modelo do template anterior foram apagadas. |
| `review.outcomeSaved` | Version 1 will be saved. | A versão 1 será salva. |
| `review.outcomeDraft` | Opens in the workflow editor to finish: | Abre no editor de workflow para terminar: |
| `review.setupModel` | choose a model for the {block} block | escolher um modelo para o bloco {block} |
| `review.setupGate` | choose the class that turns segmentation on | escolher a classe que liga a segmentação |
| `review.workflowFailed` | The project was created, but its workflow could not be saved. | O projeto foi criado, mas o workflow não pôde ser salvo. |
| `review.openEditor` | Open the editor | Abrir o editor |
| `toast.createdWithVersion` | Project created with version 1 of its workflow. | Projeto criado com a versão 1 do workflow. |
| `toast.createdDraft` | Project created. Finish the workflow, then save version 1. | Projeto criado. Termine o workflow e salve a versão 1. |
| version note | Created from the template “{name}” | Criado a partir do template “{name}” |
| editor phone empty | Open this project on a larger screen to start its workflow. | Abra este projeto numa tela maior para começar o workflow. |

Removed: `wizard.review.templateLater` and the "applied when the workflow editor arrives" half of
`wizard.template.notSure`; `wizard.classes.hint`'s "until the workflow editor adds a list per model block".

## 11. Tokens

Only existing tokens (`styles/tokens.css`): cards `--radius-md`, `--border`, `--bg-surface`; selected
`--bg-selected` + `--accent` border, `--focus-ring` on focus; unavailable text `--text-muted`, badge
neutral tone (`Badge tone="neutral"`), Recommended `tone="info"` (today); skeletons `--bg-surface-2`;
spacing `--space-2`/`--space-4`; section headings `--text-sm` semibold; motion `--dur-fast`, `--ease-out`
(off with reduced motion); touch targets `--touch`. No new token.

## 12. Backend changes

1. **B1 Template catalog (needed).** Package `workflow/templates/` in the pure library: one JSON file per
   template `{id, order, recommended, document, setup: [{node, kind: "model" | "class_set" |
   "gate_classes" | "prompts"}]}`, loaded with `importlib.resources`; `TemplateCatalog` lists them and, given
   a `BlockRegistry`, says per template `available` and `missing_blocks` (refs not registered). A mirror test
   checks, for every template whose blocks are registered, that `validate` reports **only** setup issues
   (§1), and that ids, orders and node ids are unique. Only the three usable templates ship with B1; the
   others are added by the PRs of their blocks (#59, #60, #61), so a template file never names an unknown
   port.
2. **B2 Catalog route (needed).** `GET /api/v1/workflow-templates` → `{items: [{id, order, recommended,
   name_key, summary_key, example_key, document, setup, available, missing_blocks: [{ref, name_key}]}]}`. Not
   paged (eight small items; a fixed, bounded list); the document is returned in the current schema version.
   Read-only, no project needed.
3. **B3 Output inputs (needed by Classify and Semantic templates, lands with #59).** `output@1` gains optional
   `classifications` and `semantic_mask` inputs (or `output@2`), with report rows for them. Without it those
   two templates have nothing to connect to Output.
4. **Not needed**: a "create project from template" endpoint (the wizard orchestrates the existing calls;
   Q5 asks whether one atomic call is wanted later), template storage in the database, user templates.

## 13. Split into pull requests

Small, merged at once; review fixes go in the next PR.

| # | Content | Depends on |
|---|---|---|
| B1 backend | `workflow/templates/` with `detect`, `smallObjects`, `blank`; catalog and availability; mirror tests | — |
| B2 backend | `GET /workflow-templates` and its schema | B1 |
| F1 frontend | Template step reads the catalog: diagram from the document, unavailable cards (Q2), availability line, loading/error, "pick one" (Q4); remove `TEMPLATE_BLOCKS` | B2 |
| F2 frontend | Create saves version 1 or writes the editor draft (§7.3), `workflow` stage, Review outcome lines, toasts | F1 |
| F3 frontend | Classes and models step: model per model block (model-picker components), mapping, setup fields | F2, model picker (#103 part 4) |
| F4 frontend | Editor empty state: `TemplatePicker` in `?dialog=template` (part of #63c) | F1 |
| later | Template files for classify, cascade, gated segmentation, semantic (with #59 + B3), zero-shot (with #60 and #61) | the blocks |

## 14. Reviewer checklist (designer + UX/UI)

- [ ] The common checklist of workflow-editor §11 (breakpoints 1440/1024/800/375, 320 px reflow, tokens
      only, light/dark/high contrast, en + pt, keyboard, screen reader, reduced motion, URL state).
- [ ] Blank canvas: Create → Overview; the workflow page shows version 1 = Image → Output.
- [ ] Detect objects with an imported model chosen in step 3: Create → version 1 saved with the model and
      the mapped classes; the editor opens it without issues (issue #66 done-when).
- [ ] Small objects with "Choose later": Create → editor with the Slice → Detect → Stitch draft laid out
      without overlap, "Choose a model" in the issues; nothing saved on the server.
- [ ] Unavailable templates: shown in place, disabled, with the reason; NVDA + Firefox announce them as
      unavailable with the reason; arrows skip them.
- [ ] Mini diagrams match the real documents (compare with the editor after Create).
- [ ] Switching template keeps the class list and clears model choices with the note.
- [ ] Kill the server after the project is created: Review shows the workflow error; Try again repeats only
      the workflow; Open the editor keeps the draft.
- [ ] The editor's empty-state dialog shows the same cards and availability as the wizard.
- [ ] Phone: the wizard completes with Detect objects and Choose later.

## 15. Open questions

- **Q1** When a template still needs setup that the wizard did not get (usually a Detect model, because no
  model is imported yet), should **Create** make the project and open the editor with the workflow as an
  unsaved draft (proposed, keeps "every saved version can run"), or should Create be blocked until a model
  is chosen, or should the server accept an incomplete version 1 that Predict refuses (this would undo the
  "refuse invalid saves" decision)?
- **Q2** How should a template whose blocks are not built yet appear: **disabled in its place with the
  reason and a "Coming soon" badge** (proposed), hidden until its blocks exist, or listed in a separate
  "Coming soon" row after the usable ones?
- **Q3** Should the Classes step ask for a model per model block (proposed, optional with "Choose later"),
  or should the wizard never ask about models and leave that always to the editor?
- **Q4** Should the Template step require a choice before Next (proposed: "Pick a template"), or keep
  allowing no choice and treat it as Blank canvas?
- **Q5** Is it acceptable that creation is three calls from the browser (project, classes, workflow), with
  retries repeating only what failed, or should the server get one call that creates the project, classes
  and version 1 together, so a half-created project cannot happen?
- **Q6** In pt the wizard called a template "modelo", the same word used for a model ("Escolha um modelo"
  could mean either, and the Classes step now shows both). Should pt say "modelo de workflow" for templates,
  keep "template" in English like other technical terms, or keep "modelo" for both?
- **Q7** Should the editor's empty-state dialog also mark "Recommended" on Detect objects, or only the
  wizard?
- **Q8** For Blank canvas, is saving Image → Output as version 1 right (same as the editor's blank canvas),
  or should Blank create the project with no workflow version at all?

## Answers (2026-12-26)

From the issue #66 comment.

**Decisions**

- **Q1** When a template still needs setup (e.g. Detect with no model), Create makes the project and opens
  the editor with an unsaved local draft and the issues listed. Invalid versions are still refused.
- **Q2** Templates whose blocks are not built yet stay in place, disabled, with "Coming soon" and the
  missing blocks named; they turn on when the server registers the blocks.
- **Q6** In pt the template is called "template" (English term kept); "modelo" means only the ML model.
- **Q8** Blank canvas saves Image → Output as version 1.

**Working proposals, open to review**

- **Q3** Step 3 offers one optional model choice per model block ("Choose later" by default).
- **Q4** The Template step needs a choice before Next.
- **Q5** Three browser calls (project, classes, workflow), each retried on its own.
- **Q7** "Recommended" badge in the wizard only.
