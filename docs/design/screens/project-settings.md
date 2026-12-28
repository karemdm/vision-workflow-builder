# Screen spec — Project settings

Status: **draft for review** (2026-12-26, consolidation after the panel review). Prepared with AI assistance;
every decision here needs review before it becomes binding. It collects what the retired placeholder
settings page and the wizard held, per [10-project-pipeline.md](../10-project-pipeline.md) §7 and §8. Words
and density follow [12-ui-conventions.md](../12-ui-conventions.md). App-wide settings (devices, licences,
weights consent, language, theme, storage, trash) stay on Home `/settings`.

Route: one page, `/p/:pid/settings` ([12-ui-conventions.md](../12-ui-conventions.md) §5). The sections
`general`, `classes`, `models`, `storage`, `danger` are in-page anchors (`#classes`, `#models`, ...), not path
segments; the side list scrolls to them and follows the scroll position.
Slice: S1 (general, classes, models, storage totals, danger), S3 (storage clears per block).

## 1. Sections

| Section | Content | Source |
|---|---|---|
| General | Name, description, annotation types. **S1: the types row is not shown**, because no project has a type before S2 (the new-project form asks for name and description only and `annotation_types` stays `[]`, [13](../13-slice1-contracts.md) §5.4). **From S2** the types are chosen here and at the first open of Annotate; adding a type is allowed, removing one that has labels is refused with the count | wizard Basics |
| Classes | S1: list with colour, name, move up / down and **Archive** per row, **Add a class** under the list, and an **Archived classes** list with **Restore** (hidden from pickers, labels kept). The count of labels per class comes with the annotation tables (S2). Keys 1-9 come with Annotate (S2). No class merge in S1 (deferred, [11-delivery-plan.md](../11-delivery-plan.md) §5) | wizard Classes, CL classes panel |
| Models | The **models linked to this project** (table `project_models`; models are workspace-wide): name, task, format, size, with **Import a model** (an `.onnx` path and an optional name; [model-picker.md](model-picker.md)) and **Remove from project / Remover do projeto** per row. The licence column comes when model rows carry a licence (S2, Train versions). Removing only unlinks (add it again any time; the toast offers Undo); it is refused with `model_in_use` while a Predict block of the latest canvas picks the model, listing those blocks | [model-picker.md](model-picker.md) |
| Storage | **S1:** read-only totals from `GET /projects/{pid}/storage`: items, input files, output files, temporary files and the total; clearing lives in the canvas project summary (**Clear temporary files of all blocks**, [project-canvas.md](project-canvas.md) §4.5). **S3:** per block input, output, temporary files, and **Clear temporary files** for all idle runs here too | 10 §6.3 |
| Danger zone | **Move project to the trash** (`ImpactDialog` with the counts and size, refused with `activity_running`) and a link **Open the trash** to Home trash; after the move, Home opens with a toast | 10 §6.4 |

## 2. Layout

Desktop: a left list of sections and the forms on the right, 720 px wide at most, all sections on one page.
Tablet and phone: the same single page, with the list of sections above the first form as in-page links (one
tap scrolls to a section; the URL hash follows). This replaces the earlier tabs (tablet) and list-that-opens-a-form
(phone) proposal: the page is short in S1, one scroll keeps the anchors of 12 §5, and no second navigation model
is needed. Tables (Models) fit the width or scroll inside their own region with the row actions visible. Forms save per field with an undo toast; destructive actions
use `ImpactDialog`.

## 3. Rules

- Renaming a class keeps its id. Class merge is deferred (not in S1 to S4).
- A model version or a dataset version is never removed here: it is removed through its run's "Delete output
  files" ([12](../12-ui-conventions.md) §1.4).
- The measure set is **not** here; its home is the Data screen panel (10 §2.9).
- Changing classes bumps the project's `store_revision` ([13](../13-slice1-contracts.md) §2.5), so in S1 every
  Predict block turns **Needs a run**; from S2 Annotate, Train and Evaluate too. The Classes hint says so (Open
  question 1).

## 4. Copy (en / pt)

| Key | en | pt |
|---|---|---|
| `settings.title` | Project settings | Configurações do projeto |
| `settings.classes.add` | Add a class | Adicionar classe |
| `settings.classes.archive` | Archive | Arquivar |
| `settings.classes.archivedTitle` | Archived classes | Classes arquivadas |
| `settings.classes.restore` | Restore | Restaurar |
| `settings.models.import` | Import a model | Importar modelo |
| `settings.models.remove` | Remove from project | Remover do projeto |
| `settings.models.inUse` | Used by {blocks}. Change the model there first. | Usado por {blocks}. Troque o modelo lá primeiro. |
| `settings.models.task` | Task | Tipo de modelo |
| `settings.storage.items` / `input` / `output` / `tmp` / `total` | Items · Input files · Output files · Temporary files · Total | Itens · Arquivos de entrada · Arquivos de saída · Arquivos temporários · Total |
| `settings.danger.trash` | Move project to the trash | Mover projeto para a lixeira |
| `settings.danger.openTrash` | Open the trash | Abrir a lixeira |

## 5. Delivery

Slice S1: F18 (the page) on B4c (name, description), today's class endpoints, B13 (project models) and B10
for the danger zone; storage section in S3. The endpoints the
page calls (project fields, classes, project models, trash) are listed in
[13-slice1-contracts.md](../13-slice1-contracts.md) §7. See [11-delivery-plan.md](../11-delivery-plan.md) §3.

## 6. Open questions

1. **Open question: should the Classes section warn that a change makes Predict need a run?** The hint today
   says only "Changes are saved at once." Recommended: add "Predict blocks will need a run." to the hint (and,
   from S2, name Annotate, Train and Evaluate), so an expert is not surprised by a stale canvas.
2. **Open question: the model column "task" reads "Tarefa" in pt**, which collides with the Import unit "task"
   (kept in English, decision 28). Recommended: head the column **Tipo de modelo** in pt (en stays "Task"),
   as in the copy table above.

## 7. Reviewer checklist (designer + UX/UI)

Walked on 2026-12-28 against [12](../12-ui-conventions.md), [13](../13-slice1-contracts.md) §2.5, §2.6, §5.4
and §7, and the built page (`frontend/src/projects/settings/`) at 1440, 1024 and 375 px, light and dark, en and pt.

- [x] One page at `/p/:pid/settings`; sections are in-page anchors and the side list follows the scroll (12 §5).
- [x] General saves name and description per field with an Undo toast; `project_name_taken` under the field.
- [x] Classes: add, rename, colour, reorder, archive, restore; no merge, no keys 1–9 (13 §5.4).
- [x] Models: linked models with Import a model and Remove from project; `model_in_use` names the blocks.
- [x] Danger zone: Move project to the trash on `ImpactDialog`; only the removal words of 12 §1.4 appear.
- [x] Words: "Configurações do projeto", "Remover do projeto", "Mover projeto para a lixeira"; no banned word of decision 28.
- [x] Light and dark readable; the danger section is marked by more than colour (its heading and button word).
- [x] Tablet and phone: one page with the section links on top (§2, as corrected on 2026-12-28).
- [ ] Phone: the Models table overflows at 375 px and cuts the Remove from project button.
- [ ] Remove from project is an icon-only button; §1 names it with a visible word.
- [ ] Classes hint names the blocks that will need a run (Open question 1).
- [ ] pt model column does not say "Tarefa" (Open question 2).
