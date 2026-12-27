# Screen spec — Project settings

Status: **draft for review** (2026-12-26, consolidation after the panel review). Prepared with AI assistance;
every decision here needs review before it becomes binding. It collects what the retired placeholder
settings page and the wizard held, per [10-project-pipeline.md](../10-project-pipeline.md) §7 and §8. Words
and density follow [12-ui-conventions.md](../12-ui-conventions.md). App-wide settings (devices, licences,
weights consent, language, theme, storage, trash) stay on Home `/settings`.

Route: `/p/:pid/settings/:section` with sections `general`, `classes`, `models`, `storage`, `danger`.
Slice: S1 (general, classes, models, danger), S3 (storage).

## 1. Sections

| Section | Content | Source |
|---|---|---|
| General | Name, description, annotation types (adding a type is allowed; removing one that has labels is refused with the count) | wizard Basics |
| Classes | List with colour, key 1–9, count of labels; **Add a class**, rename, merge into another, archive (hidden from pickers, labels kept) | wizard Classes, CL classes panel |
| Models | Imported models of the project (name, task, format, size, licence) with **Import a model** (model picker) and **Remove** (refused while a Predict block uses it, listing the blocks) | [model-picker.md](model-picker.md) |
| Storage | Project total and per block: input, output, temporary files; **Clear temporary files** for all idle runs | 10 §6.3 |
| Danger zone | **Move project to the trash** with the size and a link to Home trash | 10 §6.4 |

## 2. Layout

Desktop: a left list of sections and the form on the right, 720 px wide at most. Tablet: sections as tabs.
Phone: sections as a list that opens each form. Forms save per field with an undo toast; destructive actions
use `ImpactDialog`.

## 3. Rules

- Renaming a class keeps its id; merging relabels and is one action row with Undo until the next run.
- The measure set is **not** here; its home is the Data screen panel (10 §2.9).
- Changing classes marks Annotate, Train and Evaluate stale.

## 4. Copy (en / pt)

| Key | en | pt |
|---|---|---|
| `settings.title` | Project settings | Configurações do projeto |
| `settings.classes.add` | Add a class | Adicionar classe |
| `settings.classes.archive` | Archive | Arquivar |
| `settings.models.import` | Import a model | Importar modelo |
| `settings.danger.trash` | Move project to the trash | Mover projeto para a lixeira |

## 5. Open questions

None specific to this screen.
