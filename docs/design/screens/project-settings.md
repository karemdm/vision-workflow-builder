# Screen spec — Project settings

Status: **draft for review** (2026-12-26, consolidation after the panel review). Prepared with AI assistance;
every decision here needs review before it becomes binding. It collects what the retired placeholder
settings page and the wizard held, per [10-project-pipeline.md](../10-project-pipeline.md) §7 and §8. Words
and density follow [12-ui-conventions.md](../12-ui-conventions.md). App-wide settings (devices, licences,
weights consent, language, theme, storage, trash) stay on Home `/settings`.

Route: one page, `/p/:pid/settings` ([12-ui-conventions.md](../12-ui-conventions.md) §5). The sections
`general`, `classes`, `models`, `storage`, `danger` are in-page anchors (`#classes`, `#models`, ...), not path
segments; the side list scrolls to them and follows the scroll position.
Slice: S1 (general, classes, models, danger), S3 (storage).

## 1. Sections

| Section | Content | Source |
|---|---|---|
| General | Name, description, annotation types. **S1: the types are stored and shown read-only; they are not chosen** (the new-project form asks for name and description only). **From S2** the types are chosen here and at the first open of Annotate; adding a type is allowed, removing one that has labels is refused with the count | wizard Basics |
| Classes | S1: list with colour, count of labels; **Add a class**, rename, colour, reorder, archive (hidden from pickers, labels kept). Keys 1-9 come with Annotate (S2). No class merge in S1 (deferred, [11-delivery-plan.md](../11-delivery-plan.md) §5) | wizard Classes, CL classes panel |
| Models | The **models linked to this project** (table `project_models`; models are workspace-wide): name, task, format, size, licence, with **Import a model** (model picker) and **Remove from project / Remover do projeto**. Removing only unlinks (add it again any time); it is refused with `model_in_use` while a Predict block of the latest canvas picks the model, listing those blocks | [model-picker.md](model-picker.md) |
| Storage | Project total and per block: input, output, temporary files; **Clear temporary files** for all idle runs | 10 §6.3 |
| Danger zone | **Move project to the trash** with the size and a link to Home trash | 10 §6.4 |

## 2. Layout

Desktop: a left list of sections and the form on the right, 720 px wide at most. Tablet: sections as tabs.
Phone: sections as a list that opens each form. Forms save per field with an undo toast; destructive actions
use `ImpactDialog`.

## 3. Rules

- Renaming a class keeps its id. Class merge is deferred (not in S1 to S4).
- A model version or a dataset version is never removed here: it is removed through its run's "Delete output
  files" ([12](../12-ui-conventions.md) §1.4).
- The measure set is **not** here; its home is the Data screen panel (10 §2.9).
- Changing classes marks Annotate, Train and Evaluate stale.

## 4. Copy (en / pt)

| Key | en | pt |
|---|---|---|
| `settings.title` | Project settings | Configurações do projeto |
| `settings.classes.add` | Add a class | Adicionar classe |
| `settings.classes.archive` | Archive | Arquivar |
| `settings.models.import` | Import a model | Importar modelo |
| `settings.models.remove` | Remove from project | Remover do projeto |
| `settings.models.inUse` | Used by {blocks}. Change the model there first. | Usado por {blocks}. Troque o modelo lá primeiro. |
| `settings.danger.trash` | Move project to the trash | Mover projeto para a lixeira |

## 5. Delivery

Slice S1: F18 (the page) on B4c (name, description), today's class endpoints, B13 (project models) and B10
for the danger zone; storage section in S3. The endpoints the
page calls (project fields, classes, project models, trash) are listed in
[13-slice1-contracts.md](../13-slice1-contracts.md) §7. See [11-delivery-plan.md](../11-delivery-plan.md) §3.

## 6. Open questions

None specific to this screen.
