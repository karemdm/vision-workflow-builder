# Screen spec — Predict block screen (moved run detail and the item-graph editor)

Status: **draft for review** (issue #173, pipeline redesign). Prepared with AI assistance; every
decision here needs review before it becomes binding. It refines
[10-project-pipeline.md](../10-project-pipeline.md) §3.11 (Predict / Pre-annotate), §4 (the per-item
graph lives inside Predict) and §8 (the Predict page and run detail are reshaped into this screen).
Decisions 14, 16 and 19 of §0 are binding: the per-item inference graph lives in the Predict block's own
screen (today's editor).

It **folds in** [predict.md](predict.md) (issue #65): the run detail (§4.2, §5, §6, §7), the backend B1–B6
and the answers on #65 (Q1 imported data only, Q2 refuse without Output, Q7 older
versions selectable, Q9 frame-by-frame video) stay valid and are **not repeated**; this file says what
moves, what changes and how #65's remaining frontend pieces **F4** (result viewer) and **F5** (export menu,
score filter, tablet and phone) land here. #65's **F2** (item picker, "run on chosen items") is deferred
(see §4.5). The item-graph editor is [workflow-editor.md](workflow-editor.md) unchanged except §4.4 below.

The header, block switcher, run controls, **Parameters** and **Runs and files** tabs are the block screen
frame of [stage-data.md](stage-data.md) §3 (`stage/BlockFrame.tsx`). Source abbreviations (**CL**,
`CL:JS/`, **AL**, `AL:JS/`) as defined there.

Routes (12 §5): `/p/:pid/blocks/:bid/results` (default; Results of the latest run),
`/p/:pid/blocks/:bid/results/runs/:runId?status=&class=&cursor=&item=&region=` (predict.md §4 query,
unchanged), `/p/:pid/blocks/:bid/graph?v=` (Prediction steps, the item-graph editor),
`/p/:pid/blocks/:bid/parameters`, `/p/:pid/blocks/:bid/files` (Runs and files). There is no separate Runs
tab. Old routes `/p/:pid/deploy/predict…` and `/p/:pid/workflow` redirect (12 §5).

## 0. Consolidation (2026-12-26)

After three rounds of panel review the pipeline spec was consolidated ([10](../10-project-pipeline.md) §0 decisions 22–29, [11](../11-delivery-plan.md), [12](../12-ui-conventions.md)). Where this spec disagrees with the points below, the points below win; the main contradictions are also fixed in place.

- **Model source:** a project model picked in Parameters (for example an imported ONNX) **or** the current version
  of a linked Train block, so slice 1 works without any Train block ([10](../10-project-pipeline.md) §3.11).
  Models are workspace-wide and a project links them (table `project_models`); the picker lists the project's
  models and offers **Add a model from this workspace** and **Import a model**.
- **Slice 1 is predictions only** (no pre-annotate, which is S2). The default "What runs" is the picked model
  through the implicit graph, preselected when a model exists; an item graph is chosen explicitly. Zero-shot
  models run only through an item graph. At most 10,000 items per run.
- **One code path:** pre-annotate (S2) runs the same item graph in "write suggestions" mode; it skips measure
  images.
- The implicit graph is **read-only**; "Edit as graph" copies it into a new item graph.
- **Run on chosen items is deferred** (not in S1–S4, 11 §5): every run covers all items reaching the block.
- The item graph is called **Prediction steps / Passos da predição** ([12](../12-ui-conventions.md) §1).
- Routes and redirects follow [12](../12-ui-conventions.md) §5.

## 1. What exists today

| Piece | Today (`main`) | Fate |
|---|---|---|
| Runs page (`frontend/src/predict/PredictPage.tsx`, `NewPredictionForm.tsx`, `ScopeFields.tsx`, `VersionField.tsx`, `RunsList.tsx`) | Task / job scope, workflow version with mini path, disabled reasons, runs list (F1 of #65, built) | Scope and version move to the block (§4.1); the runs list becomes the Predict columns of **Runs and files** (the one `RunsTable`, 12 §1.7) |
| Run detail (`RunDetailPage.tsx`, `RunHeader.tsx`, `RunActions.tsx`, `RunBanners.tsx`, `ResultsGrid.tsx`, `ResultTile.tsx`, `ResultViewerSlot.tsx`) | Live progress, stop, resume, discard, banners, paged results grid with filters (F3, built) | Moves as is into the **Results** tab (`frontend/src/blocks/predict/`, pipeline §9.6) |
| Result viewer | Slot only (`ResultViewerSlot.tsx`), audit T1 "arrives in a later step" | **F4** here (§4.3) |
| Export menu, score filter | Not built | **F5** here (item picker F2 deferred) |
| Backend | B1 start, B2 list, B3 results, B4 export, B5 image built; `workers/run_workflow.py` resume `exact` | Kept; start takes the block's input items instead of a form scope (§10) |
| Workflow editor (`frontend/src/workflow/`) + Test on a sample (#161) | The per-item graph with versions, drafts, validation | Becomes the item-graph editor on `graph/` ("Prediction steps"), opened from this block |

Audit findings applied: P1 (grid takes the space until a selection; wraps on tablet), P2 (overlay on
thumbnails with a toggle), P3 (invalidate on the finish event), P4 (one progress line), P5 (open the editor
in the same tab; Back works), P6 (one status icon map, `StatusBadge`), T1 (no "later step" copy), K1
(`EmptyState`), second opinion F6/F7 (#166: throttled announcements, "Stop…" / "Keep running").

## 2. Goals and personas

**Goal:** run a model or an item graph over the items reaching this block, watch results arrive, read each
image with the regions drawn and explained, export them, and, in pre-annotate mode (S2), send suggestions to
Annotate, all from the block screen.

| Persona | Need | Answer |
|---|---|---|
| Newcomer | "Run the model on my images" | Pick a project model (or link a Train block); Run block; Results fill in; an implicit graph is built from the model's task |
| CV engineer | Why is this region here? | Result viewer with "Found by", cascade labels, skipped gates, item trace (predict.md §5.5, §6) |
| Data scientist | Export and filter | Export menu (whole-run CSV / JSON Lines, per-item files), class and status filters, display-only score filter |
| Annotator | Pre-annotate the next batch (S2) | Mode "Pre-annotate" writes suggestions with AL's settings; "Review in Annotate ({n} images)" |
| Expert | Edit the graph | Prediction steps tab opens today's editor with Test on a sample; versions and drafts unchanged |

## 3. Patterns mirrored

| Source | What we take | Deviation and why |
|---|---|---|
| This repo, predict.md §4.2–§7 | Run detail, viewer, region table, states, keyboard, copy keys `predict.*` | Lives under a block; scope comes from the input port |
| This repo, workflow-editor.md | Whole editor, Test on a sample, versions, drafts, save conflict | Opened from the block; empty state offers the #142 starters (pipeline Q10) |
| AL pre-annotate (`AL:JS/annotations/preannotate*.js`; `preannotate/`; `docs/PREANNOTATE.md`) | Settings line "default" / "changed" ("2 of 6 classes · NMS IoU 0.6 · +1"); class chips with All / None / Invert; defaults confidence 0.25 (or the training's suggested threshold), NMS IoU 0.5, max detections 100, class-agnostic off, min size 0, mask threshold 0.5, TTA off, tiles 0 with overlap 0.2 and "Also the whole image"; per-class search texts for open-vocabulary models; "Replace the current suggestions?" on a rerun; history with "Repeat with these settings"; empty result "Nothing at {v} or more" + "Repeat with confidence {v}" | Settings live in the block's Parameters tab; history is Runs and files. Slice 2 |
| AL pre-annotation review block ("To review": Accept as they are / Reject) | Count of images pre-annotated, link to review | Review itself happens in the Annotate block ([stage-annotate.md](stage-annotate.md)), Q3 |
| CL suggest again (`version-card.js` "Suggest again with this version"; `ml/versions/promote.py`) | Suggestions never overwrite labels; a newer model replaces pending suggestions ("A newer model replaced the suggestions of this image.") | Triggered by running this block in pre-annotate mode, not from the version card |
| CL export results (`results-dialog.js`) | "No image is copied." wording for result files | — |

## 4. Layout

Work tabs: **Results** (default) · **Prediction steps** · then the frame's **Parameters** · **Runs and
files**. Four tabs, no separate Runs tab.

### 4.1 Parameters (block params; replaces today's New prediction form)

```
│ Mode        (•) Predictions only   ( ) Pre-annotate: write suggestions to review in Annotate  (S2)    │
│ Model       [ m7 · detector (imported ONNX) ▾ ]   Add a model from this workspace · Import a model    │
│ What runs   (•) Only the picked model (implicit graph): Input → Detect → Output       [Edit as graph] │
│             ( ) Item graph [Street cascade ▾] [graph v7 (latest) ▾]   Edit graph                      │
│                 Slice → Detect → Stitch → Crop → Classify → Attach labels → Output       (mini path)  │
│ Items       All items reaching this block (1,240 from Import) · at most 10,000 per run                 │
│ Pre-annotation settings   default · 6 of 6 classes · confidence 0.25 · NMS IoU 0.5      ▸ (AL, S2)   │
│ Priority    Normal                                                                                     │
```

- **Model**: lists the project's models (`project_models`) plus the current version of a linked Train block;
  "Add a model from this workspace" links a workspace model to the project; "Import a model" opens the import
  flow. Zero-shot models are offered only with an item graph.
- **What runs** (pipeline §4): the default is the **picked model through the implicit graph**, preselected
  when a model exists (read-only; **Edit as graph** copies it into a new item graph, Q4). An item graph is
  chosen explicitly: a versioned item graph (today's `workflow_versions` table, which keeps its name) picked
  by name and version, latest preselected, older selectable (#65 Q7). Refused without an Output step
  (`prediction_no_output`, #65 Q2), without a model (`predict_no_model`), when the model's classes match none
  of the project's classes (`predict_no_class_match`) and above 10,000 items (`predict_too_many_items`).
- **Pre-annotation settings** (S2) only in pre-annotate mode: AL fields with "Default {v}.", Restore, Restore
  defaults, range errors ("Use a value between {min} and {max}."), open-vocabulary texts per class.

#### Edit as graph (design check 343)

Built in PR 341; decisions of the design check (working proposals, open to review):

- **What it does:** reads the implicit graph of the picked model and opens **Prediction steps** with it as
  unsaved changes on top of the latest item graph version (or of an empty first draft). Nothing is saved and
  What runs does not change until a version is saved.
- **On arrival** the editor shows, as a visible info note under its bar and as a polite announcement, "Copied
  the steps of the picked model. Save a version to keep them." / "Passos do modelo escolhido copiados. Salve
  uma versão para mantê-los." The note goes away on the first save or when the draft is discarded.
- **Replace dialog**, only when the item graph already has unsaved changes on this device: title "Replace the
  unsaved prediction steps?" / "Substituir os passos da predição não salvos?", text "The prediction steps
  have unsaved changes on this device. Editing this model as a graph replaces them with a copy of its steps." /
  "Os passos da predição têm alterações não salvas neste dispositivo. Editar este modelo como grafo as
  substitui por uma cópia dos passos dele.", buttons **Cancel** · **Replace** / **Cancelar** · **Substituir**.
  Decision: wording kept as built; **Replace** uses the danger style, since the unsaved changes cannot be
  brought back. Focus starts on Cancel.
- **Load failure**: "The steps of this model could not be loaded." / "Não foi possível carregar os passos
  deste modelo." next to the path, with a **Try again / Tentar de novo** link that reloads them; a refusal the
  tab already words (`predict_*`) adds no sentence. Decision: sentence kept as built; the retry is added so the
  person is never left without a next step.
- **Switch rule**, decision: confirmed as built. The first item graph version saved after Edit as graph
  switches What runs of that block to **Item graph, latest version**, and later saves keep following the
  latest. Reason: the person made the graph from this block on purpose, "latest" is the item graph default
  (§4.1), and each later save turns the block **Needs a run** (§4.4) and "Used by" names every block that
  follows it, so no change goes unseen. Discarding the copy unsaved leaves What runs as it was.
- **Phones (≤ 639 px)**, decision: confirmed, **no copy on a phone**. Edit as graph is not shown there,
  since Parameters and Prediction steps are read-only on a phone (§4.6); it must never remove a draft or
  set the switch without an editor to open it.

### 4.2 Runs (columns of Runs and files)

The runs list is not a tab: Predict adds columns to the frame's one `RunsTable` (12 §1.7), scoped to this
block: state with the shared icon map (P6), graph version, items, progress or totals, mode chip
("Pre-annotate", S2), started; row action fits the state (Stop… / Resume / Copy details). The row opens
Results at that run (`/results/runs/:runId`). Paged (25), `CursorPager`.

### 4.3 Results, desktop (≥ 1024 px): moved run detail + F4 viewer

```
┌ frame: ‹ Canvas  [Predict: street ▾]  ● Running 49 % · 612 / 1,240            [Stop…] [Export ▾]    ┐
│ Run #14 · Street cascade graph v7 · 598 done · 14 failed · 5,903 regions: vehicle 4,211 · person 1,692  ▸ │ one line (P4)
├──────────────────────────────┬──────────────────────────────────────────────────────────────────────┤
│ Status [All ▾] Class [Any ▾] │  ‹ Prev   street_041.jpg  (612 of 1,240)   Next ›                     │
│ ☑ Boxes on thumbnails (P2)   │  full image with regions (predict.md §6.1)                            │
│ grid (fills the width until  │  [Fit] [100 %] [−][+]  Boxes ☑ Masks ☑ Labels ☑  Opacity ─●─          │
│ an item is selected, P1)     │  Hide below score [0.00] ─●──  (display only, #65 Q6)                 │
│ ‹ Previous   Next ›          │  Regions (12): # · Class · Score · Found by · Labels · Mask           │
│                              │  Skipped: Classify — skipped by Condition "big enough"                │
│                              │  Item trace ▸   Copy details                                           │
└──────────────────────────────┴──────────────────────────────────────────────────────────────────────┘
```

- Pre-annotate runs (S2) add a banner when done: "{n} images got suggestions. They are not labels until
  someone accepts them." + **Review in Annotate** (opens the Annotate block fed by these items, filter
  "Suggestions to answer"); disabled with "No Annotate block uses these items yet." otherwise.
- **Export ▾** (F5, predict.md §5.6): Whole run as CSV, Whole run as JSON Lines, This image: report CSV,
  report JSON, overlay PNG; "Items finished so far" note while running.

### 4.4 Prediction steps tab

Today's editor (workflow-editor.md) at `/graph`, inside the frame with its own toolbar folded into the
frame header (editor E1 focus layout); differences:

- Back goes to the Predict block's Results, not to a sidebar.
- Empty state: "Start from: Blank / One detector / Small objects" (#142 starters, pipeline Q10), plus "Use
  the picked model only" when a model is picked.
- Saving a version does not run anything; the block turns **stale** (Needs a run) when its graph version
  changes (fingerprint, pipeline §5.2).
- Several Predict blocks may share one item graph; the editor header says "Used by 2 blocks: Predict: street,
  Predict: night".

### 4.5 Deferred: "Run on chosen items…"

Not in S1–S4 ([11](../11-delivery-plan.md) §5). Every run covers all items reaching the block. When it
arrives, it is a partial run listed in Runs and files that never marks the block up to date and never feeds
the blocks after it (Q1); the item picker is predict.md §4.1 (`ItemsGrid` + `CursorPager`, ≤ 10,000). No
button, key or copy for it ships before then.

### 4.6 Tablet and phone (F5)

- Tablet (640–1023 px): Results grid wraps (P1); selecting an item opens the viewer full width with
  Back to grid; region table under the image; Prediction steps per workflow-editor §2.2.
- Phone (≤ 639 px): Results as a one-column list with overlay thumbnails, full-screen item view with the
  region table as cards; Stop and Resume allowed; Prediction steps read-only list (workflow-editor §2.3);
  Parameters read-only (the fields show their values without inputs, and **Edit as graph** is not shown,
  §4.1 "Edit as graph").

## 5. States

predict.md §7 states stay (never run, waiting in queue, running with partial results, stopped, interrupted,
failed, done, nothing found, failed item, not found), with these changes:

| State | What shows |
|---|---|
| Not run yet | "This Predict block has not run yet." + Run block (disabled with the reason: no input items, no Output step `prediction_no_output`, no model `predict_no_model`, no class match `predict_no_class_match`, too many items `predict_too_many_items`, a run active `block_run_active`) |
| Input not ready | `input_not_ready`: "The block before it has not run yet: {block}." + Open that block |
| Needs a run (stale) | Frame banner: "The items, the graph version or the current model changed since run #{n}." |
| Pre-annotate, nothing found (S2) | AL: "Nothing at {v} or more." + **Repeat with confidence {v}** (fills Parameters, does not start) |
| Rerun over pending suggestions (S2) | Dialog "Replace the current suggestions?" listing images with pending suggestions; labels are never touched |
| Output deleted | Results: "The results of run #{n} were deleted. Run the block again to get them." |

## 6. Interactions

1. **Run block** runs the chosen graph over every input item (resolved by the server, pipeline §5.4); Results
   opens on the new run; progress via SSE; announcements per #166.
2. **Stop… / Resume / Discard**: predict.md §5.3 (resume `exact`, skips done items).
3. **Browse and inspect**: predict.md §5.4–§5.5; Prev / Next follow the filtered order across pages; region
   row ↔ drawing linked both ways.
4. **Hide below score**: display only; never changes files or counts; reset on item change is off (kept per
   run in the URL).
5. **Export**: streamed downloads (B4); per-item files from B3.
6. **Edit graph / Edit as graph**: same tab (P5); Back returns to Results with the URL state.
7. **Pre-annotate** (S2): Mode switch in Parameters → Run block → suggestions written for items without a
   person's label of that region; a newer run replaces pending suggestions of older runs; Review in Annotate.

## 7. Keyboard and screen reader

predict.md §8 applies (results grid as a roving list of buttons, ← → for Prev / Next in the
viewer, B / M / L toggles, region table as a real table linked to the drawing, every overlay fact in text);
its live-region rule (at most every 10 s) is tightened to #166: start, every 25 %, stop, end. Additions: frame keys of
stage-data §3; `g r` Results, `g g` Prediction steps; the score filter is a number field first with an optional slider (second opinion on I2).

## 8. Copy (en / pt)

Existing `predict.*` keys move with the code (predict.md §9). New keys stay in the global `en.json` /
`pt.json` until a second block with its own strings lands, then move to
`frontend/src/blocks/predict/i18n/{en,pt}.json` (12 §4). Parameters and Runs and files tab labels come from
the frame keys of stage-data §9. pt keeps workflow, score, CSV, JSON, PNG, overlay, NMS,
TTA, ETA and says "bloco"; "task" in pt (audit T3).

| Key | en | pt |
|---|---|---|
| `tabs.results` | Results | Resultados |
| `tabs.graph` | Prediction steps | Passos da predição |
| `mode.predict` | Predictions only | Só predições |
| `mode.preannotate` (S2) | Pre-annotate: write suggestions to review in Annotate | Pré-anotar: gravar sugestões para revisar em Anotar |
| `model.label` | Model | Modelo |
| `model.addWorkspace` | Add a model from this workspace | Adicionar um modelo deste workspace |
| `model.import` | Import a model | Importar um modelo |
| `what.model` | Only the picked model ({model}) | Só o modelo escolhido ({model}) |
| `what.graph` | Item graph (prediction steps) | Passos da predição (grafo por imagem) |
| `what.edit` | Edit graph | Editar grafo |
| `what.editAsGraph` | Edit as graph | Editar como grafo |
| `what.editAsGraphFailed` | The steps of this model could not be loaded. | Não foi possível carregar os passos deste modelo. |
| `what.editAsGraphRetry` | Try again | Tentar de novo |
| `what.replaceTitle` | Replace the unsaved prediction steps? | Substituir os passos da predição não salvos? |
| `what.replaceBody` | The prediction steps have unsaved changes on this device. Editing this model as a graph replaces them with a copy of its steps. | Os passos da predição têm alterações não salvas neste dispositivo. Editar este modelo como grafo as substitui por uma cópia dos passos dele. |
| `what.replace` | Replace | Substituir |
| `workflowEditor.draft.copied` | Copied the steps of the picked model. Save a version to keep them. | Passos do modelo escolhido copiados. Salve uma versão para mantê-los. |
| `items.all` | All items reaching this block ({count} from {block}) | Todos os itens que chegam a este bloco ({count} de {block}) |
| `neverRun` | This Predict block has not run yet. | Este bloco Predizer ainda não foi executado. |
| `inputNotReady` | The block before it has not run yet: {block}. | O bloco anterior ainda não foi executado: {block}. |
| `err.noOutput` | The prediction steps have no Output step. | Os passos da predição não têm um passo de saída. |
| `err.noModel` | Pick a model first. | Escolha um modelo primeiro. |
| `err.noClassMatch` | None of the model's classes match this project's classes. | Nenhuma classe do modelo corresponde às classes deste projeto. |
| `err.tooManyItems` | {count} items reach this block; a run takes at most {max}. | {count} itens chegam a este bloco; uma execução aceita no máximo {max}. |
| `err.runActive` | A run of this block is already active. | Já há uma execução ativa deste bloco. |
| `stale` | The items, the graph version or the current model changed since run #{n}. | Os itens, a versão do grafo ou o modelo atual mudaram desde a execução #{n}. |
| `pre.done` | {count, plural, one {# image got suggestions.} other {# images got suggestions.}} They are not labels until someone accepts them. | {count, plural, one {# imagem recebeu sugestões.} other {# imagens receberam sugestões.}} Elas não são rótulos até alguém aceitar. |
| `pre.review` | Review in Annotate | Revisar em Anotar |
| `pre.noAnnotate` | No Annotate block uses these items yet. | Nenhum bloco Anotar usa estes itens ainda. |
| `pre.settings` | Pre-annotation settings | Configurações da pré-anotação |
| `pre.default` | default | padrão |
| `pre.changed` | changed | alterado |
| `pre.confidence` | Minimum confidence | Confiança mínima |
| `pre.suggested` | Suggested by the training's validation: {value}. | Sugerida pela validação do treino: {value}. |
| `pre.nothing` | Nothing at {value} or more. | Nada com {value} ou mais. |
| `pre.repeat` | Repeat with confidence {value} | Repetir com confiança {value} |
| `pre.replaceTitle` | Replace the current suggestions? | Substituir as sugestões atuais? |
| `pre.prompts` | Search text of each class | Texto de busca de cada classe |
| `pre.promptHelp` | The model looks for each class by these texts, its name by default (English texts work best). | O modelo procura cada classe por estes textos, o nome dela por padrão (textos em inglês funcionam melhor). |
| `outputRemoved` | The results of run #{n} were deleted. Run the block again to get them. | Os resultados da execução #{n} foram apagados. Execute o bloco de novo para obtê-los. |
| `graph.starters` | Start from: | Começar de: |
| `graph.usedBy` | Used by {count, plural, one {# block} other {# blocks}}: {names} | Usado por {count, plural, one {# bloco} other {# blocos}}: {names} |
| `export.soFar` | Items finished so far | Itens terminados até agora |

## 9. Tokens

predict.md §11 unchanged (no new token); pre-annotate banner `--info-soft`; mode chip `--accent-soft`.
Muted text `--text-2`, overlays `--shadow-overlay`, heights from 12 §3.

## 10. Delivery

Slices and PR ids are those of [11-delivery-plan.md](../11-delivery-plan.md); endpoints and error codes are in
[13-slice1-contracts.md](../13-slice1-contracts.md) §7 and are not listed here.

- **S1:** block frame and routes F12; Predict block UI F14a (`predict/` moves into `blocks/predict/`; Results tab with viewer, export
  menu, score filter, tablet and phone; redirects) and F14b (Parameters replaces `NewPredictionForm` with
  the model picker); Prediction steps tab F15 (the editor on
  `graph/`, starters in its empty state, "Used by"); Predict service B7 (implicit graph from the model's
  task, item graph reference, `workflow_versions` kept under its name, the refusal codes of §4.1); project
  models B13 (`project_models`, the picker's "Add a model from this workspace").
- **S2:** pre-annotate mode (AL settings, banner, Review in Annotate, replace dialog, open-vocabulary texts;
  suggestions table).
- **Deferred:** run on chosen items (11 §5).

## 11. Reviewer checklist

- [ ] Common checklist of workflow-editor §11 and predict.md §13 (still valid on the moved screen).
- [ ] Four tabs only: Results, Prediction steps, Parameters, Runs and files; no Runs tab, no Settings tab.
- [ ] Old `/deploy/predict` links land on the block's `/results`; Back works; the editor opens in the same tab.
- [ ] A project with one model: What runs is preselected to the picked model through the implicit graph.
- [ ] Run block on 1,240 items; Results fill in; one progress line; status announced at 25 % steps only.
- [ ] Viewer: a cascade shows the detector in Found by and the classifier label; skipped gates in words.
- [ ] Refusals show their reason: no model, no Output step, no class match, over 10,000 items, a run active.
- [ ] Pre-annotate (S2): suggestions appear dashed in Annotate; labels untouched; rerun asks before replacing.
- [ ] Changing the graph version or promoting a model turns the block to Needs a run.
- [ ] Phone: start, stop, resume, open one result with its region cards.
- [ ] Edit as graph (design check 343, PR 341): the copy opens as unsaved changes and the switch rule holds;
      the copy note is announced but not shown, the load failure has no retry, Replace is not in the danger
      style, and on a phone Parameters stays editable and Edit as graph removes the draft and opens an empty
      read-only list (§4.1).

## 12. Open questions

**Answers (2026-12-26).** Working proposals, open to review, unless a decision is named.

- **Q1** "Run on chosen items" is **deferred** (not in S1–S4). When it arrives it is a partial run listed in
  Runs and files; it never marks the block up to date or feeds the blocks after it.
- **Q2** **Yes**, redirects from `/deploy/predict…` and `/workflow` ([12](../12-ui-conventions.md) §5).
- **Q3** Pre-annotations are reviewed **only in Annotate**; Predict shows the count and **Review in Annotate**.
- **Q4** The implicit graph is **read-only**; "Edit as graph" copies it.
- **Q5** Results are **the block run's output**, kept until removed or with the project (decision 12).

No question specific to this screen stays open.
