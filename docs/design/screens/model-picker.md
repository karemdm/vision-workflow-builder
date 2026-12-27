# Screen spec — Model picker and class mapping (Detect)

Status: **draft for review** (issue #103 part 4). Prepared with AI assistance; every decision here needs
human review before it becomes binding. It extends the Detect model slot of
[workflow-editor.md §6.1.5](workflow-editor.md#615-detect-the-model-slot-shared-with-103-part-4) and takes
over decision D7 (editing the Detect class set, §6.1.6a and §6.1.12 there). Everything not said here
(field anatomy, commits and undo, read-only, draft lock, Esc chain, tokens) follows workflow-editor.md §6.1.

**Why a separate file.** workflow-editor.md is already ~1,400 lines and its inspector part is the spec of
63b, which has shipped. The picker is one widget with its own states, copy and PR split, and it will be
reused outside the editor (Predict and pre-annotation choose a model too, 04-ml §4). A file of its own keeps
reviews small and gives those screens one place to link to. §6.1.5 of the editor spec links here.

## 1. What exists today (backend and 63b)

Read from the code on `main` (2026-12-26); the spec builds on this and names every change it needs in §9.

| Piece | Today |
|---|---|
| `GET /api/v1/models` | Workspace-wide list (models are **not** per project). `sort` = `name` \| `created_at`, `order`, cursor pagination, `limit` ≤ 500 (default 50). No text search, no delete, no rename. |
| `GET /api/v1/models/{id}` | One model; `404 model_not_found` when unknown. |
| `POST /api/v1/models/import` | Local `.onnx` path, optional `name` and `class_names` (required when the file stores none). The same file twice answers `model_already_imported`. |
| Model fields | `id`, `name`, `version` (SHA-256 of the file: a new file is always a new model row), `task` (`detection`, `classification`, `semantic_segmentation` or `zero_shot_detection`), `format` (`onnx`), `input_width`, `input_height`, `class_names` (model index order), `head` (`raw`: the Detect block runs NMS; `end_to_end`: NMS is inside the model and the block skips it; `class_scores`: a classifier; `class_map`: a semantic segmenter; `text_queries`: a zero-shot detector, `core/model_heads.py`), `size_bytes`, `created_at`. |
| Classifier import | A model is a classifier when its ONNX metadata says `task: classify`, or, with no `task` entry, when its first output is rank 2 (`[batch, classes]`) with a batch of 1 or not fixed and a class count that is not fixed or equals the number of class names. Any other rank-2 output keeps the detector rules (an `[N, 6]` output is still refused as an unbatched end-to-end head). The Classify block (`classify@1`) reads `resize` (`center_crop` by default, `stretch`, `letterbox`), `mean` and `std` from the metadata, and applies softmax unless the scores already sum to 1 (adapted from karemdm/activelabel). Detect accepts only detection models and Classify only classifiers (`workflow_model_task_mismatch`). |
| Segmenter import | A model is a semantic segmenter (`semantic_segmentation`, head `class_map`) when its ONNX metadata says `task: segment` and its first output is not rank 3, or, with no `task` entry, when its first output is rank 4 (`[batch, classes, height, width]`); the batch must be 1 or not fixed and a fixed class count must equal the number of class names. `task: segment` with a rank-3 first output is a YOLO-seg instance segmentation export and is refused for now (`model_task_unsupported`). The Semantic segmentation block (`segment_semantic@1`) reads `resize` (`stretch` by default, `letterbox`, `center_crop`), `mean` and `std` from the metadata, applies a per-pixel softmax unless the scores already sum to 1, and maps the grid back onto the image or each crop (adapted from karemdm/activelabel). It accepts only semantic segmenters. |
| Zero-shot import | A model whose ONNX metadata says `task: zero_shot_detect` is an OWL-ViT / OWLv2 export with a square input and outputs `logits` `[1, boxes, vocabulary]` and `pred_boxes` `[1, boxes, 4]`; its `class_names` are its **vocabulary**, the prompts whose text embeddings the export baked in (`docs/dev/ZERO_SHOT_MODELS.md`). The Zero-shot detect block (`zero_shot_detect@1`) picks its `prompts` from that vocabulary (`workflow_prompt_not_in_model` otherwise) and its class set maps the **prompts**, not the vocabulary, by position (`class_set_too_long` when longer than the prompts). Open question: the mapping table still lists the model's class names; for this block its rows should be the prompts. |
| `detect@1` params | `model_id` (string ≤ 64, default `""`), `score_threshold`, `iou_threshold`, `max_detections`, `classes` (class ids to keep; empty = all). |
| `node.class_set` | Ordered list of **project class ids**. Mapping is **by position**: model class `i` becomes `class_set[i]`; model classes past the end are dropped (`workflow/blocks/detect.py`). The list cannot hold a hole: every entry must be a catalog id, with no repeats (`workflow_unknown_class`, `workflow_duplicate_class`, `workflow_empty_class_set`). The order is part of the cache key. |
| Validation | `detect` reports `choose a model` (`param` `model_id`, rule `model_required`) and `class_not_in_set` for `classes`. It does **not** check that `model_id` exists, nor that the class set fits the model's class count. A missing model fails only when a run starts (`model_not_found` in `run_models`). |
| Project classes | `GET …/projects/{id}/classes` (id, name, color, position, archived); `PUT …/classes` replaces the whole active catalog (entries without `id` are created; active ones left out are archived). |
| 63b frontend | `ModelSlot.tsx`: native select of the first 100 models by name, with the loading, no-model, none-chosen, chosen, missing, load-error and read-only states of §6.1.5. `ClassFields.tsx`: the class set read-only (position and name). Changing the model never touches the class set. |

## 2. Goals and users

**Goal**: choose the model a Detect block runs and say, for each class the model finds, which project
class it becomes, so that the boxes come out with the right names, without knowing that the mapping is
positional and without leaving the editor.

| User | Need | Design answer |
|---|---|---|
| Newcomer | Pick "the vehicle model" and get it working | Picker shows name, class names and how many match the project; choosing a model fills the classes by name at once |
| CV engineer | Tell two imports of the same name apart, see input size and head kind | Each option shows `W×H`, the short version hash, and a "NMS in model" badge for `end_to_end` heads |
| Data scientist | Map `car`, `truck`, `bus` to one project class, ignore classes not needed | Mapping table per model class with a project-class select; "Not used" (§5.3, depends on Q1) |
| Keyboard / screen-reader user | Same power | ARIA combobox with listbox; mapping as a real table of labelled selects; no drag |

Not goals in this part: importing a model from the editor (the link goes to Models), foundation or
trained models (no backend yet), comparing models, per-class thresholds.

## 3. Patterns from other tools (adapted, not copied)

| Tool | What it does | What we take / avoid |
|---|---|---|
| Roboflow Workflows, Object Detection Model block ([docs](https://docs.roboflow.com/workflows/blocks/blocks/run-a-model/object-detection-model)) | The block config offers the workspace's own models, base/recommended models, and any public model by id; a class filter lists only classes the model was trained on | Take: one picker inside the block panel, grouped by source when more than one source exists; "Classes to keep" offers only the block's classes (already so). Avoid: typing a raw model id as the main path |
| CVAT, automatic annotation ([docs](https://docs.cvat.ai/docs/annotation/auto-annotation/automatic-annotation/)) | A dialog chooses a model, then maps each model label to a task label (a model's `car` can become the task's `vehicle`); task labels with no model counterpart stay unmatched; optional threshold | Take: an explicit model-class → project-class table, many model classes may differ in name from project classes. Avoid: a modal step that hides the workflow |
| LandingLens ([JSON responses](https://landinglens.docs.landing.ai/json-responses)) | Predictions carry a numeric class index; indexes are never reused after a class is deleted | Supports our stable class ids (renaming a project class never breaks a mapping); we always show names, never indexes alone |
| Azure Custom Vision ([prediction API](https://learn.microsoft.com/azure/ai-services/custom-vision-service/use-prediction-api)) | Predictions name a published iteration; tags belong to a project and iteration | Same idea as our model version (SHA-256): a different file is a different model, shown with its own class names; we show the short hash to tell imports apart |

## 4. Layout

### 4.1 Desktop (≥ 1024 px, inspector `--inspector-w` 360 px)

The slot keeps its place at the top of the Params tab (workflow-editor §6.1.2); the class section below
it becomes the mapping.

```
│ Model                                   │
│ [ yolo-vehicles · 12 MB            ▾ ]  │  combobox button (closed)
│ 3 classes · 640×640 · NMS in model      │  summary line; badge only for end_to_end
│ sha 1a2b3c4 · imported 24 Dec · Open ↗  │  Open in Models
│                                         │
│ Classes of this block   3 of 3 mapped   │  heading + status
│ ┌─────┬──────────────┬───────────────┐  │  table (caption = heading)
│ │  #  │ Model class  │ Project class │  │
│ │  1  │ car          │ [vehicle   ▾] │  │
│ │  2  │ person       │ [person    ▾] │  │
│ │  3  │ bicycle      │ [Not used  ▾] │  │
│ └─────┴──────────────┴───────────────┘  │
│ [Match by name]  [Create 1 missing…]    │  secondary buttons, only when useful
```

Popover of the picker (opens under the button, width = the inspector field, max height 60 vh, scrolls):

```
┌──────────────────────────────────────┐
│ 🔍 [ Search models               ]   │  text input, role=combobox
├──────────────────────────────────────┤
│ yolo-vehicles                 12 MB  │  option, line 1: name, size
│ 3 classes · 640×640 · NMS in model   │  line 2: facts
│ car, person, bicycle                 │  line 3: first class names (+ n more)
│ ✓ 2 of 3 match this project          │  line 4: name-match hint
├──────────────────────────────────────┤
│ yolo-vehicles (sha 9f8e7d6)   12 MB  │  same name: short hash appended
│ …                                    │
├──────────────────────────────────────┤
│ Import a model ↗                     │  footer link → Models, import tab
└──────────────────────────────────────┘
```

- Sorted by name, then `created_at` descending. Groups ("Imported", later "Foundation", "Trained in this
  project") are shown only when more than one source exists; today there is one, so no group header.
- The list loads every page (`limit` 500, follow `next_cursor`), then filters **in the browser** by name
  and class names (case- and accent-insensitive). A workspace with thousands of models is not expected in
  a local app; see Q5.
- The current model is the selected option (✓ and `aria-selected`); it is scrolled into view on open.

### 4.2 Tablet (640–1023 px, inspector in the right drawer)

Same content. The popover becomes an in-drawer panel that pushes the fields down instead of floating
(floating layers inside a drawer clip at 90 vw). All rows and selects 44 px high (`--touch`). The mapping
table keeps three columns; the `#` column narrows to the digits.

### 4.3 Phone (≤ 639 px, read-only list)

No picker. The node row of the read-only list (workflow-editor §2.3, §6.1.10) shows "Model: yolo-vehicles
(3 classes)" and the mapping as a definition list "car → vehicle", "bicycle → not used". At inspector widths
below 320 px (zoom) the table reflows to stacked rows: "1 · car" over its select.

## 5. Interactions

### 5.1 Choosing a model

- Click / Enter / Space / ↓ on the button opens the popover with focus in the search box. Typing filters;
  ↑/↓ move the active option (`aria-activedescendant`), Home/End jump, Enter chooses, Esc closes without a
  change and returns focus to the button. Tab from the search box closes the popover (no trap).
- Choosing commits at once (workflow-editor §6.1.4) as **one undo step** "Change Model on {block}" that
  holds both the new `model_id` and, when it applies, the filled class set (§5.2). Undo restores both.
- Choosing the current model again does nothing.

### 5.2 What happens to the class set when the model changes

| Before | After choosing model M | Why |
|---|---|---|
| Class set empty (new block) | Filled from M by name (§5.4); rows without a match are left for the user (§5.3) | Newcomers get a working block in one step |
| Class set already fits M (same length and every row's project class has the model class's name) | Unchanged | Nothing to do |
| Class set set for another model | **Unchanged**, and the class section shows the mismatch note (§6, "Class mismatch") with **Match by name** | Never silently replace work the user did; one click redoes it |

A filled class set is part of the same undo step as the model change (one step, label "Change Model on
{block}"); **Match by name** later is its own step "Match classes on {block}".

### 5.3 The mapping table

- One row per **model class**, in model order (from `class_names`); `#` is 1-based for people, the
  model's index is `#` − 1 (shown in the select's description for experts: "model index 0").
- **Project class** is a native `select` per row: the project's active classes in catalog order, then a
  separator, then **Not used**, then **New class “{model class}”…**. A class already chosen in another
  row stays listed but disabled with "(row {n})", so duplicates cannot be made (server
  `workflow_duplicate_class` stays authoritative).
- Each change is one undo step "Map {model class} on {block}".
- **Not used** — depends on Q1:
  - *If null entries are accepted (recommended)*: any row may be "Not used"; it is stored as `null` in
    `class_set` and the worker drops that model class. At least one row must be mapped
    (`workflow_empty_class_set`).
  - *If not*: "Not used" is offered only on a **trailing** run of rows (the stored list is cut there, as
    today). A middle row with no project class is a client error "Choose a project class, or use Not used
    only on the last rows." and the table is not committed until it is solved (same rule as "Only these"
    in workflow-editor §6.1.6b: the stored value never means something the screen does not say).
- More than 8 rows: a filter box above the table (by model or project class name) and a toggle **Only rows
  without a class**. The table shows at most 10 rows, then scrolls inside the field; the header row is
  sticky.
- **Classes to keep** (`params.classes`, §6.1.6b) lists the mapped project classes only; a class whose row
  becomes "Not used" follows the existing "Not in this block's classes any more" rule there.

### 5.4 Match by name

Matches each model class to the active project class with the same name after trimming, case folding and
accent folding (`Car ` = `car`; `Pessoa` ≠ `person`: no translation, no synonyms). Rows already mapped by
hand are kept only when the user chooses so: the button asks nothing when every changed row is empty, and
otherwise opens a small confirm popover "Replace {n} classes you chose by hand?" **Keep mine** · **Replace**.
Result announced politely: "{matched} of {total} classes matched by name."

### 5.5 Create missing classes

**Create {n} missing…** (shown when some rows have no match and no class) opens a confirm dialog that lists
the new names (editable text inputs, prefilled with the model class names, each removable), with the note
"These classes are added to the project's class list. Undo in the editor does not remove them." Cancel ·
**Add {n} classes**. It sends one `PUT …/classes` with the current active catalog plus the new entries,
then maps the rows (one undo step "Map new classes on {block}"). A single row's **New class “{name}”…**
option opens the same dialog with one name. On failure: the dialog stays open with the server message and
nothing is mapped.

### 5.6 Head kind and the IoU field

When the chosen model's `head` is `end_to_end`, the Advanced field **Overlap to merge (IoU)** stays visible
but read-only with the note "Not used: this model applies its own NMS." (the dependent-field pattern of
workflow-editor §6.1.2). The stored value is kept, so switching back to a `raw` model restores it.

## 6. States

| State | Model slot | Class section |
|---|---|---|
| Loading models | skeleton line the height of the button | skeleton of 3 rows |
| No model imported | inline empty state of §6.1.5 (icon, "No model yet…", **Open Models**) | hidden |
| Models exist, none chosen | button "Choose a model…"; after validation the error "Choose a model." | note "Choose a model first. Its classes appear here." |
| Chosen, all rows mapped | name and summary lines | table, status "3 of 3 mapped" (or "2 of 3 mapped · 1 not used") |
| Class mismatch (class set written for another model, or longer than the model's classes) | normal | warning note above the table: "These classes were set for another model. Check them, or match them by name." **Match by name**; rows beyond the model's classes listed struck through with "The model has no class {n}." and **Remove** |
| Model classes not all mapped (Q1 = no nulls, trailing rows cut) | normal | status "{n} of {total} mapped · the last {k} are not used" |
| Chosen model removed (`model_id` unknown) | disabled current option "Missing model ({id})", error "This model is no longer in Models. Choose another." | the stored class set as a read-only numbered list (project class names), note "Choose a model to check these classes." Kept as is, so choosing a model with the same classes needs no work |
| Models could not be loaded | "Could not load the models." **Try again**; the `model_id` shown as text | the class set as a read-only list; no editing until the models load (the table needs `class_names`) |
| Project classes could not be loaded | normal | "Could not load the project's classes." **Try again**; the table hidden |
| Read-only / draft lock | name as read-only text, summary, **Open in Models** | table with the project class as text, no buttons (workflow-editor §6.1.8) |

Today models cannot be deleted (no endpoint), so "model removed" comes from a workflow written in another
workspace or an edited database; it becomes common once the Models page can delete. Until the backend check
of §9 lands, the client detects it from the loaded list.

## 7. Keyboard and screen reader

- Picker: ARIA 1.2 combobox pattern with a listbox popup (button opens; the search input has
  `role="combobox"`, `aria-expanded`, `aria-controls`, `aria-activedescendant`; options `role="option"`).
  Each option's accessible name is the name; its description: "{n} classes, {W} by {H}, {size}, NMS in
  model, {k} of {n} match this project". After typing, a polite live region says "{count} models" (debounced
  500 ms). The button's name: "Model: {name}" or "Model: none chosen".
- Mapping: a `table` with `caption` "Classes of this block"; column headers `#`, "Model class", "Project
  class". Each select is labelled "Project class for {model class}, row {n}" and described by its error.
  Tab moves through the selects in row order; no arrow-key grid navigation (native controls already work).
- Status ("3 of 3 mapped") is a polite live region updated on commit only.
- Undo of a mapping step follows workflow-editor §6.1.4 (select block, reveal the row, flash
  `--bg-selected`, announce "Undone: map car on Detect vehicles").
- Touch targets 44 px on tablet; focus ring `--focus-ring` on every control; nothing relies on colour
  alone (the "NMS in model" badge has text; struck-through rows also carry the words).

## 8. Copy (en / pt)

pt keeps English technical terms (NMS, IoU, score, workflow, hash) and says "bloco". i18n keys live under
`workflowEditor.inspector.model.*` and `workflowEditor.inspector.mapping.*`.

| Key (suffix) | en | pt |
|---|---|---|
| `model.choose` | Choose a model… | Escolha um modelo… |
| `model.buttonName` | Model: {name} | Modelo: {name} |
| `model.buttonNone` | Model: none chosen | Modelo: nenhum escolhido |
| `model.search` | Search models | Buscar modelos |
| `model.results` | {count, plural, one {# model} other {# models}} | {count, plural, one {# modelo} other {# modelos}} |
| `model.noResults` | No model matches “{query}”. | Nenhum modelo corresponde a “{query}”. |
| `model.facts` | {count, plural, one {# class} other {# classes}} · {width}×{height} | {count, plural, one {# classe} other {# classes}} · {width}×{height} |
| `model.headEndToEnd` | NMS in model | NMS no modelo |
| `model.matchHint` | {matched} of {total} match this project | {matched} de {total} existem neste projeto |
| `model.moreClasses` | +{count} more | e mais {count} |
| `model.version` | sha {hash} · imported {date} | sha {hash} · importado em {date} |
| `model.importLink` | Import a model | Importar um modelo |
| `model.missing` | Missing model ({id}) | Modelo ausente ({id}) |
| `model.loadError` | Could not load the models. | Não foi possível carregar os modelos. |
| `mapping.heading` | Classes of this block | Classes deste bloco |
| `mapping.help` | Each class the model finds becomes the project class you choose. | Cada classe que o modelo encontra vira a classe do projeto que você escolher. |
| `mapping.colIndex` | # | # |
| `mapping.colModel` | Model class | Classe do modelo |
| `mapping.colProject` | Project class | Classe do projeto |
| `mapping.selectLabel` | Project class for {modelClass}, row {row} | Classe do projeto para {modelClass}, linha {row} |
| `mapping.modelIndex` | model index {index} | índice no modelo {index} |
| `mapping.notUsed` | Not used | Não usada |
| `mapping.newClass` | New class “{name}”… | Nova classe “{name}”… |
| `mapping.usedInRow` | {name} (row {row}) | {name} (linha {row}) |
| `mapping.status` | {mapped} of {total} mapped | {mapped} de {total} mapeadas |
| `mapping.statusNotUsed` | {mapped} of {total} mapped · {count} not used | {mapped} de {total} mapeadas · {count} não usadas |
| `mapping.chooseModelFirst` | Choose a model first. Its classes appear here. | Escolha um modelo primeiro. As classes dele aparecem aqui. |
| `mapping.matchByName` | Match by name | Associar pelo nome |
| `mapping.matched` | {matched} of {total} classes matched by name. | {matched} de {total} classes associadas pelo nome. |
| `mapping.replaceConfirm` | Replace {count, plural, one {# class} other {# classes}} you chose by hand? | Substituir {count, plural, one {# classe escolhida} other {# classes escolhidas}} à mão? |
| `mapping.keepMine` | Keep mine | Manter as minhas |
| `mapping.replace` | Replace | Substituir |
| `mapping.createMissing` | Create {count} missing… | Criar {count} que faltam… |
| `mapping.createTitle` | Add classes to the project | Adicionar classes ao projeto |
| `mapping.createNote` | These classes are added to the project's class list. Undo in the editor does not remove them. | Estas classes entram na lista de classes do projeto. Desfazer no editor não as remove. |
| `mapping.createConfirm` | Add {count, plural, one {# class} other {# classes}} | Adicionar {count, plural, one {# classe} other {# classes}} |
| `mapping.mismatch` | These classes were set for another model. Check them, or match them by name. | Estas classes foram definidas para outro modelo. Confira ou associe pelo nome. |
| `mapping.beyondModel` | The model has no class {row}. | O modelo não tem a classe {row}. |
| `mapping.missingModelNote` | Choose a model to check these classes. | Escolha um modelo para conferir estas classes. |
| `mapping.middleRow` | Choose a project class, or use Not used only on the last rows. | Escolha uma classe do projeto ou use Não usada só nas últimas linhas. |
| `mapping.classesLoadError` | Could not load the project's classes. | Não foi possível carregar as classes do projeto. |
| `mapping.onlyUnmapped` | Only rows without a class | Só linhas sem classe |
| `mapping.filter` | Filter classes | Filtrar classes |
| `iou.notUsedEndToEnd` | Not used: this model applies its own NMS. | Não usado: este modelo aplica o próprio NMS. |
| undo `mapOne` | Map {modelClass} on {block} | Mapear {modelClass} em {block} |
| undo `matchAll` | Match classes on {block} | Associar classes em {block} |
| undo `mapNew` | Map new classes on {block} | Mapear novas classes em {block} |
| issue `workflow_model_not_found` (§9) | {block}: the model is no longer in Models. | {block}: o modelo não está mais em Modelos. |
| issue `workflow_class_set_too_long` (§9) | {block}: has more classes than its model. | {block}: tem mais classes que o seu modelo. |

## 9. Backend changes

The picker and the table can ship on the API that exists. Two small backend pieces make the result
correct on save rather than only in the browser; one more depends on Q1.

1. **Model-aware validation (needed, small).** `POST …/workflow/validate` (and the save check) gives the
   Detect nodes' models to validation, the way it gives the class catalog: in the web layer, load the rows
   of the `model_id`s the document names and report, with `param` and `rule` set (D3 shape):
   - `workflow_model_not_found` (`param` `model_id`) when the id names no model; today this only fails when
     a run starts.
   - `workflow_class_set_too_long` when `class_set` has more entries than the model's `class_names`
     (those classes could never appear, yet Class filter and Condition would offer them downstream).
   A shorter class set stays valid (trailing model classes dropped, as designed). Mirror tests in
   `tests/…/workflow/` and the web tests; the pure `workflow` package gets a small model-facts mapping
   argument, not a database.
2. **Null entries in `class_set` (only if Q1 is yes).** `class_set: list[str | None]`; `null` = this model
   class is not used. Validation: at least one non-null, no repeats among non-null; the worker leaves null
   indexes out of `allowed`; the cache key keeps the nulls (order matters). Old documents stay valid, so no
   document migration is needed; the frontend types accept `null`.
3. **Not needed now**: a text search on `GET /models` (the client filters a full list, Q5); model delete
   and rename (Models page work); per-project model lists.

## 10. Tokens

Only existing tokens (`styles/tokens.css`): field rhythm `--space-4`; table cells `--space-2` padding,
`--border` row lines, header `--text-2` at `--text-xs`; model class names `--font-mono`; "NMS in model"
badge = the existing `Badge` neutral tone; mismatch note = banner `warning` tone (`--warning`,
`--warning-soft`); errors `--danger`; selected option `--bg-selected`, hover `--bg-hover`; popover
`--shadow-popover`, `--z-popover`, `--radius-md`; touch `--touch`. No new token.

## 11. Split into pull requests

Small, merged at once; review fixes go in the next PR.

| # | Content | Depends on |
|---|---|---|
| P1 backend | Model-aware validation: `workflow_model_not_found`, `workflow_class_set_too_long`, with `param`/`rule`; issue copy in §7.4 of the editor spec | — |
| P2 backend | Null entries in `class_set` (only if Q1 = yes) | Q1 |
| P3 frontend | Picker: combobox button + popover replacing the native select; full list over pages; search; option facts, head badge, short hash for same names, match hint; Import link; all §6 slot states | — |
| P4 frontend | Mapping table (read + edit by select), duplicates disabled, status line, filter and "only unmapped" for > 8 rows; replaces the read-only class set (D7) | P3; P2 if Q1 = yes |
| P5 frontend | Fill on model change and **Match by name** (with the replace confirm); mismatch note and rows beyond the model | P4 |
| P6 frontend | Create missing classes dialog (`PUT …/classes`) and the per-row "New class…" option | P4 |
| P7 frontend | IoU read-only note for `end_to_end` heads; phone read-only list lines | P3 |

## 12. Reviewer checklist (designer + UX/UI)

- [ ] The common checklist of workflow-editor §11 (breakpoints 1440/1024/800/375, 320 px reflow, tokens
      only, light/dark/high contrast, en + pt, keyboard, screen reader, reduced motion).
- [ ] Choose a model with mouse only, keyboard only, and NVDA + Firefox; Esc returns focus to the button.
- [ ] A new Detect block + a model whose names match the project: one step, all rows mapped, Save works;
      one Undo removes both model and classes.
- [ ] Two imports with the same name are told apart by the short hash.
- [ ] Changing the model keeps a hand-made mapping and shows the mismatch note; Match by name asks before
      replacing hand-made rows.
- [ ] A class cannot be chosen twice; "Not used" follows the Q1 decision exactly.
- [ ] Create missing classes adds them to the project and maps the rows; the dialog says undo does not
      remove them; a server error leaves nothing half done.
- [ ] Missing model, models load error, classes load error, read-only and draft lock match §6.
- [ ] `end_to_end` model: IoU field read-only with the note; value kept.
- [ ] With P1: a missing model or a too-long class set is a save-blocking issue on the right field.

## 13. Open questions

**Answers (2026-12-26, recorded on issue #103).** Answered: Q1 (yes: any model class can be "Not
used"; P2 is merged with `null` entries in `class_set`), Q2 (keep the mapping and show the mismatch note), Q4 (yes,
from the editor, with a confirmation dialog) and Q7 (both checks block saving; P1 is merged). Working proposals, open
to review: Q3 name matching with case and accent folding, no aliases yet; Q5 `GET /models` gets
`q` (merged with P2, so §9 item 3 no longer applies and the picker pages instead of loading the whole list); Q6
separate rows with the short hash until models have a lineage. Wherever this spec says "depends on Q1", read "yes".


- **Q1** Should a model class in the middle of the list be skippable ("Not used")? That needs `null`
  entries in `class_set` (backend P2). Without it, only the last model classes can be left out, and
  skipping a middle one means mapping it to some project class and unticking it in "Classes to keep".
- **Q2** When the model changes on a block that already has classes, should the editor keep them and show
  the mismatch note (proposed), or refill them by name automatically?
- **Q3** Is "match by name" with case and accent folding enough, or should it also offer a saved alias list
  per project (for example `car` → `veículo`)?
- **Q4** Should **Create missing classes** be offered from the editor at all, or should new project
  classes be added only on the Classes page?
- **Q5** Is loading the whole model list and filtering in the browser acceptable, or should
  `GET /models` get a `q` search parameter now?
- **Q6** Imports of the same file are refused, but a retrained file with the same name becomes a second,
  unrelated model. Should the picker group models by name as "versions" (no lineage exists in the backend
  today), or keep them as separate rows with the short hash?
- **Q7** Should the two validation checks of §9.1 block saving (as every issue does today), or should the
  class-count check be a warning, which would need a severity on issues?
