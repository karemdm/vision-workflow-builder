# Screen spec — Predict stage (moved run detail and the item-graph editor)

Status: **draft for review** (issue #173, pipeline redesign M0). Prepared with AI assistance; every
decision here needs review before it becomes binding. It refines
[10-project-pipeline.md](../10-project-pipeline.md) §3.11 (Predict / Pre-annotate), §4 (the per-item
graph lives inside Predict), §8 (the Predict page and run detail are reshaped into this screen) and M10
#58. Decisions 14, 16 and 19 of §0 are binding: the per-item inference graph lives in the Predict stage's
own screen (today's editor).

It **folds in** [predict.md](predict.md) (issue #65): the run detail (§4.2, §5, §6, §7), the backend B1–B6
and the answers on #65 (Q1 imported data only, Q2 refuse without Output, Q7 older
versions selectable, Q9 frame-by-frame video) stay valid and are **not repeated**; this file says what
moves, what changes and how #65's remaining frontend pieces **F2** (item picker), **F4** (result viewer)
and **F5** (export menu, score filter, tablet and phone) land here. The item-graph editor is
[workflow-editor.md](workflow-editor.md) unchanged except §4.4 below.

The header, stage switcher, run controls, Settings and **Runs and files** tabs are the stage screen frame
of [stage-data.md](stage-data.md) §3. Source abbreviations (**CL**, `CL:JS/`, **AL**, `AL:JS/`) as defined
there.

Routes: `/p/:pid/blocks/:bid/predict` (Results of the latest run), `/p/:pid/blocks/:bid/predict/runs/:runId?status=&class=&cursor=&item=&region=`
(predict.md §4 query, unchanged), `/p/:pid/blocks/:bid/graph?v=` (item-graph editor). Old routes
`/p/:pid/deploy/predict…` and `/p/:pid/workflow` redirect (pipeline M10 #60).

## 0. Consolidation (2026-12-26)

After three rounds of panel review the pipeline spec was consolidated ([10](../10-project-pipeline.md) §0 decisions 22–29, [11](../11-delivery-plan.md), [12](../12-ui-conventions.md)). Where this spec disagrees with the points below, the points below win; the main contradictions are also fixed in place.

- **Model source:** a project model picked in Parameters (for example an imported ONNX) **or** the current version
  of a linked Train block, so slice 1 works without any Train block ([10](../10-project-pipeline.md) §3.11).
- **One code path:** pre-annotate runs the same item graph in "write suggestions" mode; it skips measure images.
- The implicit graph is **read-only**; "Edit as graph" copies it into a new item graph.
- The item graph is called **Prediction steps / Passos da predição** ([12](../12-ui-conventions.md) §1).
- Routes and redirects follow [12](../12-ui-conventions.md) §5.

## 1. What exists today

| Piece | Today (`main`) | Fate |
|---|---|---|
| Runs page (`frontend/src/predict/PredictPage.tsx`, `NewPredictionForm.tsx`, `ScopeFields.tsx`, `VersionField.tsx`, `RunsList.tsx`) | Task / job scope, workflow version with mini path, disabled reasons, runs list (F1 of #65, built) | Scope and version move to the block (§4.1); the runs list becomes the **Runs** tab |
| Run detail (`RunDetailPage.tsx`, `RunHeader.tsx`, `RunActions.tsx`, `RunBanners.tsx`, `ResultsGrid.tsx`, `ResultTile.tsx`, `ResultViewerSlot.tsx`) | Live progress, stop, resume, discard, banners, paged results grid with filters (F3, built) | Moves as is into the **Results** tab (`frontend/src/blocks/predict/`, pipeline §9.6) |
| Result viewer | Slot only (`ResultViewerSlot.tsx`), audit T1 "arrives in a later step" | **F4** here (§4.3) |
| Item picker, export menu, score filter | Not built | **F2**, **F5** here |
| Backend | B1 start, B2 list, B3 results, B4 export, B5 image built; `workers/run_workflow.py` resume `exact` | Kept; start takes the block's input items instead of a form scope (§9) |
| Workflow editor (`frontend/src/workflow/`) + Test on a sample (#161) | The per-item graph with versions, drafts, validation | Becomes the item-graph editor on `graph/` (pipeline M1 #7), opened from this stage |

Audit findings applied: P1 (grid takes the space until a selection; wraps on tablet), P2 (overlay on
thumbnails with a toggle), P3 (invalidate on the finish event), P4 (one progress line), P5 (open the editor
in the same tab; Back works), P6 (one status icon map, `StatusBadge`), T1 (no "later step" copy), K1
(`EmptyState`), second opinion F6/F7 (#166: throttled announcements, "Stop…" / "Keep running").

## 2. Goals and personas

**Goal:** run a model or an item graph over the items reaching this stage, watch results arrive, read each
image with the regions drawn and explained, export them, and, in pre-annotate mode, send suggestions to
Annotate, all from the stage screen.

| Persona | Need | Answer |
|---|---|---|
| Newcomer | "Run the model on my images" | Link a Train or a model; Run block; Results fill in; an implicit graph is built from the model's task |
| CV engineer | Why is this region here? | Result viewer with "Found by", cascade labels, skipped gates, item trace (predict.md §5.5, §6) |
| Data scientist | Export and filter | Export menu (whole-run CSV / JSON Lines, per-item files), class and status filters, display-only score filter |
| Annotation lead | Pre-annotate the next batch | Mode "Pre-annotate" writes suggestions with AL's settings; "Review in Annotate ({n} images)" |
| Expert | Edit the graph | Item graph tab opens today's editor with Test on a sample; versions and drafts unchanged |

## 3. Patterns mirrored

| Source | What we take | Deviation and why |
|---|---|---|
| This repo, predict.md §4.2–§7 | Run detail, viewer, region table, states, keyboard, copy keys `predict.*` | Lives under a block; scope comes from the input port |
| This repo, workflow-editor.md | Whole editor, Test on a sample, versions, drafts, save conflict | Opened from the stage; empty state offers the #142 starters (pipeline Q10) |
| AL pre-annotate (`AL:JS/annotations/preannotate*.js`; `preannotate/`; `docs/PREANNOTATE.md`) | Settings line "default" / "changed" ("2 of 6 classes · NMS IoU 0.6 · +1"); class chips with All / None / Invert; defaults confidence 0.25 (or the training's suggested threshold), NMS IoU 0.5, max detections 100, class-agnostic off, min size 0, mask threshold 0.5, TTA off, tiles 0 with overlap 0.2 and "Also the whole image"; per-class search texts for open-vocabulary models; "Replace the current suggestions?" on a rerun; history with "Repeat with these settings"; empty result "Nothing at {v} or more" + "Repeat with confidence {v}" | Settings live in the block's Settings tab; history is the Runs tab |
| AL pre-annotation review block ("To review": Accept as they are / Reject) | Count of images pre-annotated, link to review | Review itself happens in the Annotate stage ([stage-annotate.md](stage-annotate.md)), Q3 |
| CL suggest again (`version-card.js` "Suggest again with this version"; `ml/versions/promote.py`) | Suggestions never overwrite labels; a newer model replaces pending suggestions ("A newer model replaced the suggestions of this image.") | Triggered by running this stage in pre-annotate mode, not from the version card |
| CL export results (`results-dialog.js`) | "No image is copied." wording for result files | — |

## 4. Layout

Work tabs: **Results** (default) · **Runs** · **Item graph** · Settings · Runs and files.

### 4.1 Settings (block params; replaces today's New prediction form)

```
│ Mode        (•) Predictions only   ( ) Pre-annotate: write suggestions to review in Annotate          │
│ What runs   (•) Item graph [Street cascade ▾] [Version 7 (latest) ▾]   Edit graph                     │
│                 Slice → Detect → Stitch → Crop → Classify → Attach labels → Output       (mini path)  │
│             ( ) Only the linked model (m7 current of "Train: detector"): Input → Detect → Output      │
│ Items       All items reaching this stage (1,240 from Review)                                          │
│ Pre-annotation settings   default · 6 of 6 classes · confidence 0.25 · NMS IoU 0.5      ▸ (AL)        │
│ Priority    Normal                                                                                     │
```

- **What runs** (pipeline §4): a versioned item graph (today's `workflow_versions`, renamed
  `item_graph_versions`) picked by name and version, latest preselected, older selectable (#65 Q7); or the
  implicit graph built from the linked `model` (read-only, "Customise graph" copies it into a new item graph,
  Q4). Refused without an Output block (`predict_no_output`, #65 Q2) or a model (`predict_no_model`).
- **Pre-annotation settings** only in pre-annotate mode: AL fields with "Default {v}.", Restore, Restore
  defaults, range errors ("Use a value between {min} and {max}."), open-vocabulary texts per class.

### 4.2 Runs (moved RunsList)

Today's list scoped to this block: state with the shared icon map (P6), version, items, progress or totals,
mode chip ("Pre-annotate"), started; row action fits the state (Stop… / Resume / Copy details); a partial run
on chosen items carries "Chosen items ({n})". The row opens Results at that run. Paged (25), `CursorPager`.

### 4.3 Results, desktop (≥ 1024 px): moved run detail + F4 viewer

```
┌ frame: ‹ Canvas  [Predict: street ▾]  ● Running 49 % · 612 / 1,240            [Stop…] [Export ▾]    ┐
│ Run #14 · Street cascade v7 · 598 done · 14 failed · 5,903 regions: vehicle 4,211 · person 1,692  ▸ │ one line (P4)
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

- Pre-annotate runs add a banner when done: "{n} images got suggestions. They are not labels until someone
  accepts them." + **Review in Annotate** (opens the Annotate stage fed by these items, filter "Suggestions
  to review"); disabled with "No Annotate stage uses these items yet." otherwise.
- **Export ▾** (F5, predict.md §5.6): Whole run as CSV, Whole run as JSON Lines, This image: report CSV,
  report JSON, overlay PNG; "Items finished so far" note while running.

### 4.4 Item graph tab

Today's editor (workflow-editor.md) at `/graph`, inside the frame with its own toolbar folded into the
frame header (editor E1 focus layout); differences:

- Back goes to the Predict stage, not to a stage sidebar.
- Empty state: "Start from: Blank / One detector / Small objects" (#142 starters, pipeline Q10), plus "Use
  the linked model only" when a model is linked.
- Saving a version does not run anything; the stage turns **stale** when its graph version changes
  (fingerprint, pipeline §5.2).
- Several Predict stages may share one item graph; the editor header says "Used by 2 stages: Predict: street,
  Predict: night".

### 4.5 F2 item picker: "Run on chosen items…"

From the Run block split button: **Run on chosen items…** opens the picker (predict.md §4.1 item picker:
`ItemsGrid` + `CursorPager`, multi-select, "Select this page", task filter, count always visible, ≤ 10,000),
limited to the items reaching this stage. The run is a **partial run**: it shows in Runs with "Chosen items",
never marks the block up to date and never feeds downstream (Q1).

### 4.6 Tablet and phone (F5)

- Tablet (640–1023 px): Results grid wraps (P1); selecting an item opens the viewer full width with
  Back to grid; region table under the image; Item graph per workflow-editor §2.2.
- Phone (≤ 639 px): Results as a one-column list with overlay thumbnails, full-screen item view with the
  region table as cards; Stop and Resume allowed; Item graph read-only list (workflow-editor §2.3); Settings
  read-only.

## 5. States

predict.md §7 states stay (never run, waiting in queue, running with partial results, stopped, interrupted,
failed, done, nothing found, failed item, not found), with these changes:

| State | What shows |
|---|---|
| Never run | "This Predict stage has not run yet." + Run block (disabled with the reason: no input items, no Output, no model) |
| Input not ready | `input_not_ready`: "The stage before it has not run yet: {block}." + Open that stage |
| Stale | Frame banner: "The items, the graph version or the current model changed since run #{n}." |
| Pre-annotate, nothing found | AL: "Nothing at {v} or more." + **Repeat with confidence {v}** (fills Settings, does not start) |
| Rerun over pending suggestions | Dialog "Replace the current suggestions?" listing images with pending suggestions; labels are never touched |
| Output removed | Results: "The results of run #{n} were removed. Run the block again to get them." |

## 6. Interactions

1. **Run block** runs the chosen graph over every input item (resolved by the server, pipeline §5.4); Results
   opens on the new run; progress via SSE; announcements per #166.
2. **Stop… / Resume / Discard**: predict.md §5.3 (resume `exact`, skips done items).
3. **Browse and inspect**: predict.md §5.4–§5.5; Prev / Next follow the filtered order across pages; region
   row ↔ drawing linked both ways.
4. **Hide below score**: display only; never changes files or counts; reset on item change is off (kept per
   run in the URL).
5. **Export**: streamed downloads (B4); per-item files from B3.
6. **Edit graph**: same tab (P5); Back returns to Results with the URL state.
7. **Pre-annotate**: Mode switch in Settings → Run block → suggestions written for items without a person's
   label of that region; a newer run replaces pending suggestions of older runs; Review in Annotate.

## 7. Keyboard and screen reader

predict.md §8 applies (results grid as a roving list of buttons, ← → for Prev / Next in the
viewer, B / M / L toggles, region table as a real table linked to the drawing, every overlay fact in text);
its live-region rule (at most every 10 s) is tightened to #166: start, every 25 %, stop, end. Additions: frame keys of
stage-data §3; `g r` Results, `g g` Item graph; the item picker is a listbox with "Select this page" as a
checkbox; the score filter is a number field first with an optional slider (second opinion on I2).

## 8. Copy (en / pt)

Existing `predict.*` keys move with the code (predict.md §9). New keys in
`frontend/src/blocks/predict/i18n/{en,pt}.json`; pt keeps workflow, score, CSV, JSON, PNG, overlay, NMS,
TTA, ETA and says "bloco"; "task" in pt (audit T3).

| Key | en | pt |
|---|---|---|
| `tabs.results` | Results | Resultados |
| `tabs.runs` | Runs | Execuções |
| `tabs.graph` | Item graph | Grafo por item |
| `mode.predict` | Predictions only | Só predições |
| `mode.preannotate` | Pre-annotate: write suggestions to review in Annotate | Pré-anotar: gravar sugestões para revisar em Anotar |
| `what.graph` | Item graph | Grafo por item |
| `what.model` | Only the linked model ({model}) | Só o modelo conectado ({model}) |
| `what.customise` | Customise graph | Personalizar grafo |
| `what.edit` | Edit graph | Editar grafo |
| `items.all` | All items reaching this stage ({count} from {block}) | Todos os itens que chegam a esta etapa ({count} de {block}) |
| `runChosen` | Run on chosen items… | Executar em itens escolhidos… |
| `chosenChip` | Chosen items ({count}) | Itens escolhidos ({count}) |
| `chosenNote` | A run on chosen items does not update this stage or the stages after it. | Uma execução em itens escolhidos não atualiza esta etapa nem as seguintes. |
| `neverRun` | This Predict stage has not run yet. | Esta etapa Predizer ainda não foi executada. |
| `inputNotReady` | The stage before it has not run yet: {block}. | A etapa anterior ainda não foi executada: {block}. |
| `stale` | The items, the graph version or the current model changed since run #{n}. | Os itens, a versão do grafo ou o modelo atual mudaram desde a execução #{n}. |
| `pre.done` | {count, plural, one {# image got suggestions.} other {# images got suggestions.}} They are not labels until someone accepts them. | {count, plural, one {# imagem recebeu sugestões.} other {# imagens receberam sugestões.}} Elas não são rótulos até alguém aceitar. |
| `pre.review` | Review in Annotate | Revisar em Anotar |
| `pre.noAnnotate` | No Annotate stage uses these items yet. | Nenhuma etapa Anotar usa estes itens ainda. |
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
| `outputRemoved` | The results of run #{n} were removed. Run the block again to get them. | Os resultados da execução #{n} foram removidos. Execute o bloco de novo para obtê-los. |
| `graph.starters` | Start from: | Começar de: |
| `graph.usedBy` | Used by {count, plural, one {# stage} other {# stages}}: {names} | Usado por {count, plural, one {# etapa} other {# etapas}}: {names} |
| `export.soFar` | Items finished so far | Itens terminados até agora |

## 9. Tokens

predict.md §11 unchanged (no new token); pre-annotate banner `--info-soft`; mode chip `--accent-soft`;
partial-run chip neutral `--bg-surface-2`.

## 10. Backend needs

| Need | Pipeline item |
|---|---|
| Predict block: sub-graph reference, implicit graph from the model's task, pre-annotate mode writing suggestions, partial runs on chosen items | M7 #36 |
| Open-vocabulary pre-annotation option | M7 #37 |
| Move `tasks/predictions.py`, `prediction_results.py`, `prediction_export.py`, `workflow_runs.py` to `blocks/predict/`; `workflow_versions` → `item_graph_versions` | M1 #5, #6 |
| B1 start takes the block run's resolved input items; B2 list filtered by block; B3–B5 unchanged | M2 #12, #13 (predict.md §10) |
| `predict_no_output`, `predict_no_model`, `input_not_ready` codes | M2 #8 (§3.18) |
| Suggestions table written by pre-annotate, replacing pending older ones | M3 #16, M6 #34 |
| Results as output artifacts (remove output, sizes); answers #65 Q5 (retention) | M2 #11, #14 |

## 11. Pull requests

| # | Content | Depends on |
|---|---|---|
| P1 | Move `frontend/src/predict/` to `blocks/predict/` in the stage frame: Runs tab, Results tab; redirects | stage-data F1, M1 #7 |
| P2 | Settings: mode, what runs (graph / implicit), items summary; replaces the New prediction form | M7 #36 |
| P3 (#65 F4) | Result viewer: image, boxes, masks, toggles, zoom, region table linked, Found by, skipped, trace, Copy details; thumbnails with overlay (P2 audit) | B3, B5 (built) |
| P4 (#65 F5) | Export menu, display-only score filter, tablet layout, phone list and item view | P3, B4 (built) |
| P5 (#65 F2) | Run on chosen items: item picker dialog and partial runs | P1, M7 #36 |
| P6 | Item graph tab: editor on `graph/` opened from the stage, starters, "Used by" | M1 #7 |
| P7 | Pre-annotate settings (AL), banner, Review in Annotate, replace dialog, open-vocabulary texts | M7 #36, #37 |

## 12. Reviewer checklist

- [ ] Common checklist of workflow-editor §11 and predict.md §13 (still valid on the moved screen).
- [ ] Old `/deploy/predict` links land on the stage; Back works; the editor opens in the same tab.
- [ ] Run block on 1,240 items; Results fill in; one progress line; status announced at 25 % steps only.
- [ ] Viewer: a cascade shows the detector in Found by and the classifier label; skipped gates in words.
- [ ] Run on chosen items: listed as partial; the stage stays stale and downstream untouched.
- [ ] Pre-annotate: suggestions appear dashed in Annotate; labels untouched; rerun asks before replacing.
- [ ] Changing the graph version or promoting a model turns the stage stale.
- [ ] Phone: start, stop, resume, open one result with its region cards.

## 13. Open questions

**Answers (2026-12-26).** Working proposals, open to review, unless a decision is named.

- **Q1** "Run on chosen items" is **a partial run** listed in Runs; it never marks the block up to date or feeds
  the blocks after it.
- **Q2** **Yes**, redirects from `/deploy/predict…` and `/workflow` ([12](../12-ui-conventions.md) §5).
- **Q3** Pre-annotations are reviewed **only in Annotate**; Predict shows the count and **Review in Annotate**.
- **Q4** The implicit graph is **read-only**; "Edit as graph" copies it.
- **Q5** Results are **the block run's output**, kept until removed or with the project (decision 12).

No question specific to this screen stays open.
