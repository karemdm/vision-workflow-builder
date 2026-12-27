# 12 — UI conventions for the project pipeline (vocabulary, components, routes, density)

Status: **proposal for review** (2026-12-26). Prepared with AI assistance after three rounds of panel review;
every proposal here needs human review (designer and UX/UI) before it becomes binding. Only the decisions in
[10-project-pipeline.md](10-project-pipeline.md) §0 are binding; the rows below that restate one cite its
number. Part of #172 and #173.

This file is the **one source** for words, verbs, state names, shared components, layering, routes and
density used by every screen spec in [screens/](screens/). When a screen spec written before 2026-12-26
disagrees with this file, this file wins and the screen spec is corrected in its next edit.

## 1. Vocabulary

### 1.1 Core words (en / pt)

| Concept | en (UI) | pt (UI) | Rule |
|---|---|---|---|
| A node on the project canvas | block | bloco | Decision 28. The UI never says "stage" / "etapa" for it. Design prose may say "block screen" for the full screen a block opens. Older specs say "stage screen": read "block screen" |
| The full screen a block opens | block screen (the page title is the block's name) | tela do bloco | No word on screen; the title is the block name |
| The project map | canvas | canvas | One per project (decision 18) |
| An element of the per-item graph inside Predict | step | passo | Only inside Predict's graph tab, labelled "Prediction steps" / "Passos da predição". Code keeps `inference_graph/blocks/` (no rename) |
| Import unit | task | task | Decision 4 and 28: stays English in pt |
| Slice of a task | job | job | Decision 4 and 28 |
| Stage of a job (annotation, validation, accepted) | job stage | fase do job | Not shown in v1 (single-user, decision 26: jobs have Mark job done / Reopen job). "estágio" reads as internship in pt-BR; "etapa" is banned by decision 28 |
| Images kept to measure every model | measure set | conjunto de medida | Decision 23. Never "test set" in the UI; Split shows "test part = measure set" |
| Hidden frozen copy a Train run learns from | training snapshot | cópia de treino | Shown only on the model card ("Learned from snapshot 12") |
| Run of a block | run | execução | Block runs and action rows share one table (§4) |
| A button feature recorded as a run without a node | action | ação | Decision 25 |
| Model suggestion on an image | suggestion | sugestão | CL wording; never "prediction" inside Annotate |
| Model output in Predict | prediction | predição | |
| Technical terms that stay English in pt | split, SAM, embedding, recall, mAP, task, job, workflow, NMS, SAHI, crop, ONNX | same | Decision 28 and the project's "keep English terms" rule |
| Items vs images | Column heads, port names: **Items**; sentences: **images** (frames in a tooltip) | Itens / imagens | One rule everywhere |
| Spelling | US: label, labeled, labeling | — | As CL strings |

### 1.2 Block names (decision 28)

| Type id | en | pt |
|---|---|---|
| `import_data` | Import | Importar |
| `select_items` | Select items | Selecionar itens |
| `quality` | Quality | Qualidade |
| `duplicates` | Duplicates | Duplicatas |
| `outliers` | Outliers | Outliers |
| `label_check` | Label check | Verificar rótulos |
| `review` | Review images | Revisar imagens |
| `annotate` | Annotate | Anotar |
| `predict` | Predict | Predizer |
| `split` | Split | Split |
| `train_foundation`, `train_traditional` | Train (one palette tile, 10 §3.13) | Treinar |
| `evaluate` | Evaluate | Avaliar |

The tooltip of every block name shows the English name and the type id. "Review" alone is reserved for the
block; suggestions are **answered** in Annotate ("Suggestions to answer"), and Train's pre-start check is
**Check settings**, so the product has one "Review".

### 1.3 Version names (always prefixed at first mention and in pickers)

| Thing | Shown as | Notes |
|---|---|---|
| Saved canvas | canvas v12 | The canvas button says **Save**; history in a menu. "Version" alone is never used for it |
| Split output | split v4 | Dataset version, kind `split` |
| Measure set | measure set v2 | Grows only by appending (decision 23) |
| Training snapshot | snapshot 12 | Model card only |
| Model version | model m7 (short: m7) | CL `models/m<N>/` |
| Item graph | graph v7 | Inside Predict |

### 1.4 Removal ladder (decision 27)

| Act | en | pt | Reversible | Where |
|---|---|---|---|---|
| Hide from learning and counts, keep labels | Ignore | Ignorar | Yes (Restore / Restaurar) | Images (CL "exclude") |
| Move to the trash | Move to trash | Mover para a lixeira | Yes until emptied | Images, tasks, projects |
| Destroy | Delete for good | Apagar de vez | No | Images, tasks, projects (only from the Trash for projects) |
| Free regenerable files | Clear | Limpar | Regenerable | Temporary files, caches |
| Drop a finding | Dismiss | Dispensar | Yes | A finding of a check; also a geometry warning ("Dispensar este") |
| Destroy a run's files | Delete output files / Delete input files | Apagar arquivos de saída / de entrada | No | Run rows; input under **Advanced** (decision 12) |
| Read-only, hidden from the list | Archive | Arquivar | Yes | Projects |
| Unlink a shared thing | Remove from project | Remover do projeto | Yes (add it again) | An imported model in Project settings (models are workspace-wide) |

A job is never removed on its own (its images go through the image actions). A dataset version or model
version is removed through its run's **Delete output files**.

"Excluir" never appears in pt. A project's menu says **Move to trash**, never "Delete".

### 1.5 Run and done verbs

| Level | Verb (en / pt) |
|---|---|
| Run one block | Run block / Executar bloco (manifest `run_label` may change it: Split "Create split" / "Criar split"; Train "Start training" / "Iniciar treino"). One primary in the frame header only; no second footer primary |
| Block and its downstream | Run from here / Executar a partir daqui |
| Whole canvas | Run pipeline / Executar pipeline (opens the plan preview, 10 §5.1) |
| Stop | Stop / Parar (dialog says what is kept) |
| Human block finished | Mark done / Marcar como concluído (Review: Mark reviewed / Marcar como revisado) |
| Human block reopened | Reopen / Reabrir |
| A job reopened | Reopen job / Reabrir job |
| One image finished | Mark complete / Marcar como completa |
| A job (single-user v1) | Mark job done / Marcar job como concluído |

### 1.6 Block states (one map, `StatusChip`, icon + word, never colour alone)

| State | en | pt | Notes |
|---|---|---|---|
| `never_run` | Not run yet | Ainda não executado | |
| `up_to_date` | Up to date | Atualizado | |
| `stale` | Needs a run | Precisa executar | Chip tooltip and panel say why: "12 labels changed, 3 images ignored" |
| `queued` | Queued | Na fila | |
| `waiting_deps` | Waiting for blocks before it | Aguardando blocos anteriores | Release model (10 §5.4) |
| `running` | Running 42 % | Executando 42 % | |
| `waiting_user` | Waiting for you | Aguardando você | Human blocks; single-user v1 (decision 26) |
| `done` (human) | Done | Concluído | Does not reopen on Run pipeline (10 §5.3) |
| `failed` | Failed | Falhou | |
| `cancelled` | Stopped | Parado | Home row reads "Needs a run" |
| `output_removed` | Output deleted | Saída apagada | Home row reads "Needs a run" |

The plan preview marks an unticked block **Skipped / Pulado**: a plan word, not a state. Home's pipeline
word collapses `stale`, `cancelled` and `output_removed` into "Needs a run" on purpose.

### 1.7 Other names that had several meanings

| Old | New |
|---|---|
| "Settings" for app, project, block tab and canvas panel tab | App: **Settings**. Project: **Project settings**. Block tab and canvas panel: **Parameters** / Parâmetros |
| "Results" for canvas panel tab and Predict results | Canvas panel tab: **Last run** / Última execução. "Results" only for predictions and metrics |
| "Runs" in three places | One `RunsTable` (§4): frame tab **Runs and files**; Train and Predict add columns to it, no second tab |
| Interval written "± 0.03" and "(0.68–0.74)" | Always "0.71 (0.68–0.74)", with n: "on 118 images, 14 groups" |

## 2. Undo, selection, paging

- **Undo.** The action runs at once on the server; Undo calls the inverse endpoint (no delayed commit).
  Toast 10 s for moves to trash, 5 s for Ignore and answers to suggestions; the timer pauses on hover and
  focus. `Ctrl+Z` outside text fields undoes the last bulk action. The **Ignored** tab (and Trash) is the
  lasting path back (WCAG 2.2.1).
- **Selection ≠ focus** (third review M2, #177). Selection: 2 px accent border + `--bg-selected` tint + a
  check mark. Focus: the ring with offset. Same rule for tiles, rows, nodes and radio cards.
- **Paging.** One `ThumbnailGrid` and one `DataTable` (#179). Grids page by columns × rows with a position
  readout "1,240–1,290 of 10,000"; server lists (Home, Trash) page by 50. No virtualised infinite scroll in
  v1; virtualise inside a page only above about 200 tiles. "Select all matching" is a filter token plus
  excluded ids, never a list of loaded ids.
- **Zoom threshold.** One constant, 50 %: below it nodes show icon, name and state only. Minimap on from 12
  blocks; both ship with slice 3, when curation makes canvases larger (third review C1, #180).

## 3. Density tokens (#178, #176, #177)

| Token | `pointer: fine` | `pointer: coarse` | Replaces |
|---|---|---|---|
| `--control-h` | 32 px | 44 px | `min-height: var(--touch)` on controls (46 uses) |
| `--control-h-sm` | 28 px | 44 px | literal 28 px |
| `--row-h` | 36 px | 44 px | 60 px rows |
| `--touch` | 44 px hit area (kept) | 44 px | — |
| `--bar-h` | 40 px | 48 px | per-spec 36/44/48 px bars |
| `--runs-strip-h` | 32 px (one line) | 40 px | — |
| `--port-size` | 12 px | 16 px | literal 12 px |
| `--border-width-strong` | 2 px | 2 px | literal 2 px borders |
| `--leading-sm`, `--leading-md`, `--leading-xl`, `--leading-2xl` | 20, 24, 28, 32 px | same | inherited 1.5 |
| `--dur-fast`, `--dur-base`, `--dur-slow` | 120, 180, 240 ms | same | adds the third step |
| `--shadow-raised`, `--shadow-overlay` | new | same | one shadow for five layers |

The Annotate tool rail is `--control-h` wide with a `--touch` hit area on coarse pointers. Colours stay the
existing tokens; muted text uses `--text-2` until #150 lands, and every state chip gets a contrast test.
Older specs that say `--text-muted` mean `--text-2`, and `--shadow-popover` means `--shadow-overlay`.

## 4. Shared components and layering (frontend)

| Piece | Home under `frontend/src/` | Built from (today) |
|---|---|---|
| Block screen frame: header, back link, block switcher, state chip + key count, run split button, tabs, stale banner, blocked card, measure-set chip slot | `stage/BlockFrame.tsx` | none |
| Run controls: run, run from here, run selected, cancel, retry, refusal reason; gate dialogs (licence, weights consent); plan preview | `pipeline/useRunActions.ts`, `pipeline/RunMenu.tsx`, `pipeline/PlanPreviewDialog.tsx`, `pipeline/GateDialog.tsx` | `predict/RunActions.tsx` |
| State chip (one icon map) | `common/status/StatusChip.tsx`; domain maps beside their domain (`pipeline/blockStates.ts`, `activity/`) | `data/ActivityStatusBadge.tsx`, `components/Badge.tsx` |
| Thumbnail grid | `common/grid/ThumbnailGrid.tsx`, `ItemThumb.tsx`, `useRovingGrid.ts` | `data/ItemsGrid.tsx`, `predict/ResultsGrid.tsx` (both migrate in one PR) |
| Table | `common/table/DataTable.tsx` (sticky head, `aria-sort`, right-aligned numbers, `--row-h`) | ad hoc tables |
| Selection and bulk bar | `common/selection/selectionModel.ts` (pure), `useSelection.ts`, `BulkBar.tsx`, `useUndoToast.ts` | none |
| Impact dialog (trash, delete for good, delete run files, empty trash) | `common/dialogs/ImpactDialog.tsx` (impact query on open, Cancel focused, button names the choice and count) | `components/Dialog.tsx` |
| Runs table (block runs and action rows) | `pipeline/useBlockRuns.ts`, `pipeline/RunsTable.tsx` (`variant`: compact for the canvas panel, table for the frame tab; blocks add columns through the registry) | `predict/RunsList.tsx` |
| Parameters form | `graph/inspector/` rendered by `pipeline/BlockParameters.tsx` with a `width` prop | `workflow/inspector/*` |
| Measure-set chip | `pipeline/MeasureSetChip.tsx` (read-only, links to the Data panel) | none |
| URL filters and scope | `common/url/useUrlFilters.ts`, `common/forms/ScopeSelect.tsx` | `data/dataParams.ts` |
| Threshold field (number, optional slider and histogram, live count) | `common/forms/ThresholdField.tsx` | `workflow/inspector/NumberField.tsx` |
| Announcements, throttled refresh | `common/live/` | `predict/useAnnouncement.ts` |
| Chart with table toggle (in-house SVG; no chart library in slices 1–2) | `common/charts/ChartWithTable.tsx` | none |
| Stop dialog | `common/dialogs/StopDialog.tsx` (body prop) | Predict stop dialog |

**Layering** (corrects 10 §9.3, which put the frame in `canvas/` and created a cycle):

```text
common/  <-  graph/ , pipeline/  <-  canvas/ , stage/  <-  blocks/_registry.ts (+ blocks/<id>)  <-  app/routes
```

- `pipeline/` (frontend domain module): api, query keys, block state map, run actions, runs table, SSE
  patching, shared dialogs. Imports only `common/` and the platform modules.
- `blocks/<id>` import `common/`, `pipeline/` and `graph/inspector`; never `canvas/`, `stage/` or another
  block. The registry loads block views lazily (`React.lazy`).
- Platform modules stay where they are: `api/`, `i18n/`, `activity/`, `preferences/`, `storage/`,
  `navigation/paths.ts`. `components/` and the generic parts of `data/` move to `common/` once (F1 in
  [11-delivery-plan.md](11-delivery-plan.md)).
- Enforced by ESLint `no-restricted-imports` per folder and `frontend/tests/rules/layers.test.ts`, mirroring
  `tests/rules/test_layers.py`. Each shared piece is tested once; consumers test only their wiring.
- Block strings stay in the global `en.json` / `pt.json` until the second block with its own strings lands;
  then `blocks/<id>/i18n` is merged by `import.meta.glob` and the parity test covers it.

**Live updates.** One `EventSource` (today's `/events`); the bus signal gains `projectId`, `blockId`,
`blockRunId`, `pipelineRunId`. `pipeline/usePipelineEvents.ts` patches one block's state with a 2 s
coalescer; nodes read their own state through a `select`, so a tick re-renders one node. ETA comes from the
server (`eta_seconds`). Mutations that change items or labels call one `invalidateAfterDataChange(pid)`.

## 5. Routes

| URL | Screen |
|---|---|
| `/` | Home (projects) |
| `/projects/new` | New project |
| `/settings`, `/settings/{devices,licences,storage,trash,health}` | App settings |
| `/activity` | Activity (kept) |
| `/p/:pid` | replace-redirect to `/p/:pid/canvas` |
| `/p/:pid/canvas?node=&panel=parameters\|lastrun&view=list&v=` | Project canvas |
| `/p/:pid/blocks/:bid` | redirect to the block's default tab (registry `defaultView`) |
| `/p/:pid/blocks/:bid/:tab/*` | Block screen. Tabs are path segments; `parameters` and `files` belong to the frame. Examples: `/import`, `/tasks`, `/images` (Import; its `import` tab is its parameters), `/results`, `/results/runs/:runId`, `/graph`, `/findings`, `/review`, `/select`, `/jobs`, `/annotate`, `/split`, `/train`, `/versions`, `/evaluate` |
| `/p/:pid/data` → `/p/:pid/data/tasks` | Project-wide Data (no block header): `/data/tasks`, `/data/tasks/:taskId` (today's URL, kept), `/data/images`, `/data/measure-set` (S2) |
| `/p/:pid/models` | Project models: imported models and every Train version (Train's Versions tab is its per-block filter) |
| `/p/:pid/settings` | Project settings, one page; sections are in-page anchors (`#general`, `#classes`, `#models`, `#storage`, `#danger`) ([screens/project-settings.md](screens/project-settings.md)) |

- Filters, cursors, the selected item and the open run are query parameters; dialogs are not in the URL.
- The selected block is `node=` everywhere (the frame's back link uses it).
- **Redirects** (`replace`, one per moved screen, landing in the PR that moves it; a `routes.test` table
  lists every old URL): `/p/:pid/workflow*` → first Predict block's `/graph`, else canvas;
  `/p/:pid/deploy/predict*` → first Predict block's `/results…`; `/p/:pid/data/import` → the first Import
  block's `/import` tab, else canvas; `/label*`, `/train*`, `/results`, `/deploy/export`, `/data/quality`,
  `/data/items/*`, `/data/videos/*` → canvas.
- Sidebar: Canvas, Data, Models, Activity, Project settings. Models appears when slice 2 ships model
  versions; until then imported models are listed in Project settings.
