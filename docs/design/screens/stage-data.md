# Screen spec — Data stage (Import: tasks, jobs, items, import options)

Status: **draft for review** (issue #173, pipeline redesign M0). Prepared with AI assistance; every
decision here needs review before it becomes binding. It refines
[10-project-pipeline.md](../10-project-pipeline.md) §2.3 (tasks and jobs), §3.2 (Import), §6.3 (remove
buttons) and §7.2 (a stage opens its own full screen). Decisions 4, 12, 14 and 16 of §0 are binding.

This file also defines the **stage screen frame** (§3) shared by every stage screen:
[stage-curation.md](stage-curation.md), [stage-annotate.md](stage-annotate.md),
[stage-split.md](stage-split.md), [stage-train.md](stage-train.md), [stage-predict.md](stage-predict.md).
Field anatomy, dialogs, toasts, focus rules and the common checklist follow
[workflow-editor.md](workflow-editor.md) §7–§11 and are not repeated.

**Source abbreviations** (both repos Apache-2.0, same author). **CL** = `karemdm/continuous-learning`;
`CL:JS/` = `src/continuous_learning/web/static/js/`; CL strings in `src/continuous_learning/i18n/{en,pt}.json`;
CL UX rules in `docs/UX.md`. **AL** = `karemdm/activelabel`; `AL:JS/` = `src/activelabel/web/static/js/cv/`;
AL strings in `src/activelabel/i18n/{en,pt}.json`.

Routes: `/p/:pid/blocks/:bid/data` (opened from an Import block: its tasks preselected) and
`/p/:pid/data` (sidebar entry of §8 of the pipeline spec: every task of the project, no block header).

## 0. Consolidation (2026-12-26)

After three rounds of panel review the pipeline spec was consolidated ([10](../10-project-pipeline.md) §0 decisions 22–29, [11](../11-delivery-plan.md), [12](../12-ui-conventions.md)). Where this spec disagrees with the points below, the points below win; the main contradictions are also fixed in place.

- **Measure set panel** lives here ([10](../10-project-pipeline.md) §2.9, decision 23): set aside images to
  measure (default 20 %, at least 10 per class, whole videos, from the group map), add more later (append-only),
  list them, and show "40 of 248 labelled". Every other screen shows only a read-only measure-set chip that links
  here.
- **Video import shows a frame plan** before importing: sampling (every Nth frame or N per second) → number of
  frames and size per video and in total (10 §2.3).
- Version 1 is single-user (decision 26): no assignee column; a job has **Mark job done**.
- **Negatives:** "Reviewed, no objects" is CL's `complete` / `absent` mark (10 §2.4).
- Words follow decision 27: **Ignore / Ignorar**, Move to trash, Delete for good / Apagar de vez.
- Routes: project-wide Data at `/p/:pid/data`; the Import block's tabs at `/p/:pid/blocks/:bid/:tab`.

## 1. What exists today

| Piece | Today (`main`, 2026-12-26) |
|---|---|
| Tasks list | `frontend/src/data/TasksPage.tsx`: table of tasks, cursor paged (`CursorPager`) |
| Task detail | `TaskPage.tsx` + `JobsSection.tsx`: jobs with stage, state, assignee, filters (audit D5: needs an Apply button, scrolls sideways on phones) |
| Import | `ImportPage.tsx`, three steps `source → settings → confirm` (`importForm.ts`): folder path, task name, job size, recursive, video `targetFps` / `everyNth` / `maxFrames` / frame format, near-duplicate distance. Backend `tasks/import_preview.py`, `import_apply.py`, `workers/import_data.py`. Always a **new** task; images only, no annotation files |
| Items | `ItemsGrid.tsx`, per task (`GET /tasks/{id}/items?job_id=`); thumbnails from `GET /items/{id}/image?size=256` (B5, built) |
| Not built | Add to an existing task, annotation import, project-wide item list, item states (ignore, trash, delete for good), delete impact, the block frame |

Audit findings still relevant and applied here: D1 (thumbnail-first tiles, density, page size multiple of
columns), D2 (skeleton tiles), D3 (thumbnails in the import preview), D4 (show only relevant fields),
D5 (filters apply on change, stacked job rows on phones), D6 (lower case mid-sentence), D7/#139 (jobs
numbered from 1), L3/L4 (stable title, "Tasks" tab name), S1 (shared stepper and footer, #152), T3 (pt
says "task" everywhere), F9/#167 (path checked on Continue, recent folders, formats listed), X9.

## 2. Goals and personas

**Goal:** bring images, videos and annotation files into tasks split into jobs, many times, and see and
manage what is in the store, with the same flow as CL's Data page and AL's New task dialog.

| Persona | Need | Answer |
|---|---|---|
| Newcomer | "Put my folder in" | The empty screen is one drop zone and one button; defaults make a new task of 50-image jobs |
| Annotation lead | Split work, assign people, see progress | Tasks table with job rows: progress, stage, assignee, "Annotate this job" |
| Data scientist | Add a second batch to the same task, bring COCO labels | Import target "Add to an existing task"; annotation file check with class mapping (AL) |
| Expert | Fast, keyboard, big sets | Keyboard grid (CL `grid-keys.js`), paged lists, URL state, recent folders |

## 3. Stage screen frame (shared by all stage screens)

Every stage screen uses one frame, `frontend/src/canvas/StageFrame.tsx` (pipeline spec §9.3), so the six
specs only describe the **Work** area.

```
┌ ‹ Canvas   [▣ Import: site A ▾]   ● Up to date · 1,240 images · 3 tasks      [Run block ▾] [⋯] ┐
│ Work tabs of the stage …                         │ Settings │ Runs and files                   │
├──────────────────────────────────────────────────────────────────────────────────────────────────┤
│ work area                                                                                        │
```

- **Back link** "‹ Canvas" returns to `/p/:pid/canvas?block=:bid` with the block selected.
- **Stage switcher** (the name is a menu button): every block of the pipeline in run order with its state
  icon, so the user walks stage to stage without the canvas (decision 16: the screen is the main place to
  work). `Alt+↑ / Alt+↓` go to the previous / next block in run order.
- **State chip**: the canvas states (never run, up to date, stale, queued, running n %, waiting for
  people, failed, cancelled, output removed), icon + word, never colour alone; plus the block's one key
  count (pipeline spec §7.2).
- **Run block** split button: *Run block* / *Run from here*; Cancel while running (dialog per #166: trigger
  "Stop…", dismiss "Keep running"). Human stages replace it with **Mark done** / **Mark reviewed**.
  Disabled with the reason under it (`input_not_ready`, `block_run_active`, validation codes of §3.18).
- **⋯ menu**: Open on canvas, Rename block, Clear temporary files.
- **Tabs**: the stage's work tabs, then **Settings** (the block's schema inspector of workflow-editor §6.1
  at full width, plus `blocks/<id>/Inspector.tsx`) and **Runs and files** (below). Tab in the URL
  (`/data/tasks`, `/data/images`…), arrow keys move (CL `pages/models.js` tablist pattern).
- **Runs and files** (decision 12, pipeline §6.3): table of block runs, newest first, cursor paged:
  run, started, duration, state, input / output / tmp sizes, actions **Clear temporary files** (warns
  "Resume will no longer be possible" on a resumable run), **Remove output**, **Remove input** (dialog
  lists dependents; the row stays with "Output removed"). Footer: total of this block. Disabled while a run
  is active, with the reason.
- **Stale banner** under the header when the block is stale: "Inputs or settings changed since the last
  run." + Run block.

Breakpoints of the frame: ≥ 1024 px one header row; 640–1023 the counts move under the name; ≤ 639 the
header is two rows, tabs scroll with a fade cue (X9), Run sits in the bottom bar.

## 4. Patterns mirrored

| Source | What we take | Deviation and why |
|---|---|---|
| CL Data page (`docs/UX.md` §3.3, §3.3.1; `CL:JS/pages/data.js`, `components/data/*`) | Header context line, Import menu as primary, Trash button, report strip, tabs Tasks / Images, drop anywhere | CL's Curation tab is the Curation stage here; Data links to it |
| CL Import a folder (`components/data/data-import.js`, `GET /api/browse`) | Path field + Browse picker, "Keep mask images with their photos", hint "Import a labeled dataset" when subfolders exist | — |
| CL task plan line (`ui.tasks.plan.*`), `projects/tasks.py` | "N jobs of up to X images.", task never empty, name `Task <n>` unique ignoring case, ≤ 100 chars | Job size default **50** (decision 4) instead of CL's empty = one job |
| CL progress card + report (`import-card.js`, `import-report.js`, `import-session.js`) | Phases, "Canceling is safe…", counts added / duplicates / refused / ignored, "Show the new images" with a "New" badge | Progress from the activity SSE (today's `ImportProgress.tsx`), not polling |
| CL tasks table (`ui.tasks.*`, `ui.jobs.*`, `components/job-card.js`) | Columns, expanding job rows, "Show N more jobs" after 30, delete button carries the count, delete job renumbers | Adds stage and assignee per job (D13; AL reads them from CVAT only) |
| AL tasks toolbar (`AL:JS/images/tasks_table.js`, `task_filter.js`) | Search "by name or number", progress filter, "Showing {shown} of {total}" | — |
| AL New task (`AL:JS/images/new_task.js`) | Help "A task is the batch… a job is a slice of it…", field validation copy | — |
| AL annotation import (`AL:JS/annotations/annotations.js`, `import_modes.js`, `class_map.js`; `docs/IMPORT.md`) | Check → report → choose action; format by content; class mapping table; modes merge / add / replace with a safety copy; nothing written until confirmed | One flow with image import (the Import block takes images and/or annotations, decision 4); AL keeps them in separate steps |
| CL Images grid (`image-grid.js`, `grid/grid-*.js`, `data-sort.js`) | Toolbar order, S/M/L sizes, listbox grid with keyboard, selection bar, lightbox | Cursor pages instead of CL's 120-item window (03-architecture §4) |
| CL / AL delete (`ui.data.remove.*`; `AL web/core/dataset_usage.py`) | Radios Move to trash / Delete for good; AL delete-impact lines | Shared with Curation, see [stage-curation.md](stage-curation.md) §6.4 |

## 5. Layout

Work tabs: **Tasks** (default) · **Images** · **Import** (the block's import form; in `/p/:pid/data` it
is a button that asks which Import block to use, or adds one).

### 5.1 Desktop (≥ 1024 px): Tasks

```
┌ frame header ───────────────────────────────────────────────────────────────────────────────────┐
│ [Tasks 3] Images 1,240  Import          │ Settings │ Runs and files          [Trash (4)] [Import] │
├──────────────────────────────────────────────────────────────────────────────────────────────────┤
│ A task is a batch of images added together. It is split into jobs: smaller parts to annotate…   │ muted
│ [Search tasks by name or number ]  Progress [Any ▾]  ☑ Only this block's tasks   Showing 3 of 3  │
│ Task              Images  Jobs  Progress              Created      Actions                      │
│ ▾ Site A March     1,000   20   ▓▓▓▓░░░░ 412 of 1,000  24 Dec      Show images  ⋯               │
│    Job 1  Images 1–50   ▓▓▓▓▓▓▓▓ Done  Stage: accepted  Assignee: Ana ▾  Show images  Annotate  │
│    Job 2  Images 51–100 ▓▓▓░░░░ 21 of 50  Stage: annotation  Assignee: —  Show images  Annotate  │
│    … Show 18 more jobs                                                                          │
│ ▸ Site B           240    5    ▓░░░░░░░ 12 of 240      25 Dec      Show images  ⋯               │
│                                              ‹ Previous   Next ›                                │
└──────────────────────────────────────────────────────────────────────────────────────────────────┘
```

- **Row menu**: Rename task, Import more into this task (opens Import with the target preset), Delete task.
- **Job row**: "Job k" (from 1), item range, progress "{labeled} of {total} labeled" or ✓ Done, stage
  (annotation / validation / accepted), state, assignee select (optional, free text as today), **Show
  images** (Images tab filtered), **Annotate** (opens the Annotate stage fed by this block at this job;
  disabled with "No Annotate stage uses these items yet." and a link "Add one on the canvas"), ⋯ Delete job.
- Badges: "Upload cut off" (CL `ui.tasks.incomplete`), "Receiving images", "Video".

### 5.2 Desktop: Images

```
│ Task [All tasks ▾] Job [All jobs ▾] [Search by file name…] [All|Unlabeled|Labeled|Ignored ] Class ▾ │
│ Sort [Date added ▾ ↓]   Size [S|M|L]   Select all shown (120)                                    │
│ ┌──┐┌──┐┌──┐┌──┐┌──┐┌──┐┌──┐┌──┐┌──┐┌──┐  …   (square tiles, contain, outlines toggle)           │
│ Showing 1–120 of 1,240                              ‹ Previous   Next ›                          │
│ ─ selection bar (36 px, sticky): 12 selected · Open in Annotate · Move to task · Move to trash ·  │
│   Ignore  ▾ · Clear selection                                                                     │
```

- Tiles: thumbnail first (D1), name on hover/focus and as `alt`, class chip, state mark (✓ complete, half
  circle in progress, empty circle no object; CL), finding chip when curation ran ("Blurry +2", CL
  `curation-findings-view.js`), "New" badge after an import. Page size = 4 rows × columns (D1).
- Lightbox: original, "7 of 150", size, Prev/Next, Show labels, primary **Open in Annotate**.

### 5.3 Desktop: Import (one form, two-column with a live plan)

```
│ 1 Source ─ 2 What to bring ─ 3 Check ─ 4 Import                       (Stepper, #152)           │
│ Source       [ D:\cams\siteA                           ] [Browse…]   Recent ▾                    │
│              Accepted: jpg, jpeg, png, bmp, tif, tiff, webp, mp4, avi, mov; COCO, YOLO, VOC, CVAT…│
│ Into         (•) A new task   Name [Task 4        ]  Images per job [50]                         │
│              ( ) An existing task [Site A March ▾]  new items go into new jobs at its end         │
│ Plan         21 jobs of up to 50 images.                                     (aria-live)          │
│ Videos       Every [5] th frame · at most [—] frames          (only when the folder has videos, D4)│
│ Annotations  Found 1 COCO file (detection). [Check them]                     (only when found)    │
│                                                         [Back]            [Continue]            │
```

Step 3 **Check** shows the preview (today's `import_preview.py`): counts, six thumbnails or frames (D3),
disk use, duplicates by SHA; and, when annotation files were found, the AL report: matched images, images
without annotations, annotations, "Classes found" chips, problems; the class mapping table ("Classes the
project does not have", default "New class", "Match by number", "All as new classes", live summary); and the
mode fieldset "The project already has annotations" (Complete = merge, default; Add objects; Replace, with
"A safety copy is made first"). Step 4 queues the block run and shows the progress card in place.

### 5.4 Tablet (640–1023 px) and phone (≤ 639 px)

- Tablet: Tasks table hides Created; filters behind **Filters (n)** under 1100 px (CL); import form one
  column; grid 4–6 columns.
- Phone (pipeline §7.4: data read-only except trash and restore): Tasks as stacked cards, job rows stacked
  (D5) with progress and stage; Images 3 columns, selection bar becomes `[×] 3 selected · ⋯`; Import is
  not offered ("Import from a larger screen", the path field needs the computer's folders).

## 6. States

| State | What shows |
|---|---|
| Empty project | One dashed drop zone: "No images yet" / "This project has no images yet. Drop a folder here or choose a folder." + **Import a folder** + docs link (CL `ui.data.empty.*`) |
| Block never run | Work area: "This Import block has not run yet." + **Set up the import** (opens Import tab) |
| Loading | Skeleton rows and tiles (D2, K1), counts never "(0)" (X8) |
| Importing | Progress card at the top of every tab: phase, source, bar, "{done} of {total} images", ETA when known, **Cancel import** + "Canceling is safe: the images already imported are kept." |
| Report | 40 px strip: counts with tooltips, **Show the new images**, **Details**, **Hide report**; clean reports become a toast after 10 s (CL) |
| Filter empty | "No image matches this filter." + Clear filters; search: "No image has “{query}” in its file name." |
| Busy | Task delete, move or trash refused while a run uses the task: reason in words + **Open Activity** |
| Error | Banner with the server message (codes rendered by the client, #149) + Try again |
| Not found | Block or project not found → the project-not-found page (N3) |

## 7. Interactions

1. **Import into a new task**: path → Continue (path checked here, error at the field, F9) → What to bring
   → Check → **Import {n} images**. The block's params store the source and options; the run is a block
   run (pipeline §5.4), so Run block on the frame repeats the same import (duplicates are skipped by SHA).
2. **Import into an existing task**: "An existing task" or the row menu "Import more into this task"; plan
   line "Adds 4 jobs at the end of Site A March (jobs 21–24)."
3. **Annotations only**: a source with annotation files and no new images matches them to project items by
   relative name, then case-insensitive name, then file name (AL `docs/IMPORT.md`), Q5.
4. **Move to task** (CL `ui.data.task_move.*`): dialog with "A new task" or an existing one; stored job
   lengths keep the other items in their jobs (pipeline §2.3).
5. **Move to trash / Delete for good**: the shared delete dialog of [stage-curation.md](stage-curation.md)
   §6.4 (radios, impact lines, button with the count). **Trash** dialog: thumbnails, Select all, Restore
   selected (back into its job, or a new task if the task is gone, CL), Delete selected for good, Empty trash.
6. **Delete task** (AL + CL): "Delete task “{name}”?" with the count and, when dataset versions use it,
   the AL second dialog listing versions, runs and models; button "Delete task, {n} images to the trash".
7. **Assign a job**: assignee select saves on change with a "Saved" status; stage moves happen in Annotate.

## 8. Keyboard and screen reader

- Grid: `role="listbox"`, `aria-multiselectable`, label "Images. Use the arrow keys to move, Space to select
  and Enter to open." Arrows, Home/End, Shift+arrows, Space, Ctrl+A, Esc, Enter (CL `grid/grid-keys.js`).
- Tasks table: real `<table>` with caption; the expand button is `aria-expanded` and names the task.
- Progress card: `role="status"`, announces start, every 25 %, finish, failure only (#166 F6).
- Shortcuts by physical key (`event.code`): `g t` Tasks, `g i` Images, `/` search, `?` help.
- Dialogs: Close button and Esc, focus returns to the trigger; destructive dialogs focus Cancel.

## 9. Copy (en / pt)

Keys in `frontend/src/blocks/import_data/i18n/{en,pt}.json` under `data.*`; frame keys under `stage.*` in
`frontend/src/canvas/i18n`. pt keeps task, job, batch, COCO, YOLO, SHA. ICU plurals.

| Key | en | pt |
|---|---|---|
| `stage.back` | Canvas | Canvas |
| `stage.switcher` | Go to another stage | Ir para outra etapa |
| `stage.run` | Run block | Executar bloco |
| `stage.runFrom` | Run from here | Executar a partir daqui |
| `stage.stop` | Stop… | Parar… |
| `stage.keepRunning` | Keep running | Continuar executando |
| `stage.tabs.settings` | Settings | Configurações |
| `stage.tabs.runs` | Runs and files | Execuções e arquivos |
| `stage.files.clearTmp` | Clear temporary files | Limpar arquivos temporários |
| `stage.files.clearTmpResume` | Resume will no longer be possible. | Não será mais possível retomar. |
| `stage.files.removeOutput` | Remove output | Remover saída |
| `stage.files.removeInput` | Remove input | Remover entrada |
| `stage.files.removed` | Output removed | Saída removida |
| `stage.stale` | Inputs or settings changed since the last run. | As entradas ou as configurações mudaram desde a última execução. |
| `data.context` | {items, plural, one {# image} other {# images}} · {tasks, plural, one {# task} other {# tasks}} · {labeled} labeled ({share}) | {items, plural, one {# imagem} other {# imagens}} · {tasks, plural, one {# task} other {# tasks}} · {labeled} rotuladas ({share}) |
| `data.tabs.tasks` | Tasks | Tasks |
| `data.tabs.images` | Images | Imagens |
| `data.tabs.import` | Import | Importar |
| `data.tasks.what` | A task is a batch of images added together. It is split into jobs: smaller parts to annotate one after another. | Uma task é um batch de imagens adicionadas juntas. Ela é dividida em jobs: partes menores para anotar uma depois da outra. |
| `data.tasks.onlyBlock` | Only this block's tasks | Só as tasks deste bloco |
| `data.tasks.importMore` | Import more into this task | Importar mais para esta task |
| `data.jobs.row` | Job {n} · Images {first}–{last} | Job {n} · Imagens {first}–{last} |
| `data.jobs.annotate` | Annotate | Anotar |
| `data.jobs.noAnnotate` | No Annotate stage uses these items yet. | Nenhuma etapa Anotar usa estes itens ainda. |
| `data.import.into` | Into | Para |
| `data.import.newTask` | A new task | Uma task nova |
| `data.import.existingTask` | An existing task | Uma task existente |
| `data.import.jobSize` | Images per job | Imagens por job |
| `data.import.plan` | {jobs, plural, one {One job with all # images.} other {# jobs of up to {size} images.}} | {jobs, plural, one {Um job com todas as # imagens.} other {# jobs de até {size} imagens.}} |
| `data.import.planAppend` | Adds {jobs} jobs at the end of {task} (jobs {first}–{last}). | Adiciona {jobs} jobs no fim de {task} (jobs {first}–{last}). |
| `data.import.formats` | Accepted: jpg, jpeg, png, bmp, tif, tiff, webp and videos; annotations in COCO, YOLO, Pascal VOC, CVAT, MOT or class folders. Copies are detected and not added twice. | Aceitos: jpg, jpeg, png, bmp, tif, tiff, webp e vídeos; anotações em COCO, YOLO, Pascal VOC, CVAT, MOT ou pastas de classes. Cópias são detectadas e não entram duas vezes. |
| `data.import.annotationsFound` | Found {count} {format} files ({task}). | {count} arquivos {format} encontrados ({task}). |
| `data.import.modeLegend` | The project already has annotations | O projeto já tem anotações |
| `data.import.modeMerge` | Complete: only images with no annotation yet get them | Completar: só imagens ainda sem anotação recebem |
| `data.import.modeAdd` | Add objects: annotated images keep theirs and get the missing ones | Adicionar objetos: imagens anotadas mantêm as suas e recebem as que faltam |
| `data.import.modeReplace` | Replace: remove the current annotations first. A safety copy is made first. | Substituir: remove as anotações atuais antes. Uma cópia de segurança é feita antes. |
| `data.import.cancelSafe` | Canceling is safe: the images already imported are kept. | Cancelar é seguro: as imagens já importadas são mantidas. |
| `data.import.showNew` | Show the new images | Mostrar as imagens novas |
| `data.empty.title` | No images yet | Nenhuma imagem ainda |
| `data.empty.body` | This project has no images yet. Drop a folder here or choose a folder. | Este projeto ainda não tem imagens. Solte uma pasta aqui ou escolha uma pasta. |
| `data.neverRun` | This Import block has not run yet. | Este bloco Importar ainda não foi executado. |
| `data.phoneImport` | Import from a larger screen: it reads folders of this computer. | Importe em uma tela maior: a importação lê pastas deste computador. |
| `data.grid.label` | Images. Use the arrow keys to move, Space to select and Enter to open. | Imagens. Use as setas para mover, Espaço para selecionar e Enter para abrir. |
| `data.selection.moveTask` | Move to task | Mover para task |
| `data.selection.trash` | Move to trash | Mover para a lixeira |
| `data.task.deleteTitle` | Delete task “{name}”? | Apagar a task “{name}”? |
| `data.task.deleteButton` | Delete task, {count, plural, one {# image} other {# images}} to the trash | Apagar task, {count, plural, one {# imagem} other {# imagens}} para a lixeira |

## 10. Tokens

Existing tokens only: tiles `--radius-md`, `--bg-surface-2`, selected tile accent outline + `--focus-ring`
(C3), `--border-control` for inputs, progress `--accent` on `--bg-surface-2`, report tones
`--success/-soft`, `--info/-soft`, `--warning/-soft`, `--danger/-soft`, drop veil `--bg-overlay`,
sticky bars `--z-sticky`, numbers tabular in `--font-mono`, `--touch` on phones, `--measure` for prose.
Waiting on #150 for `--text-muted` contrast. No new token.

## 11. Backend needs

| Need | Pipeline item |
|---|---|
| Import into a new or existing task, job lengths, empty-task rule, `Task <n>` naming | M3 #18 |
| Item states (ignore, trash, delete for good), removal listeners, `POST /projects/{pid}/items/delete-impact` | M3 #17 |
| Import block wrapping today's import; params = today's form + target task; output = items of its tasks or last run | M4 #21 |
| Annotation formats with staging (`check` token, report, class map, modes, safety copy) | M4 #22 |
| Project-wide item list with filters and keyset paging (shared with Select items) | M4 #23 |
| Block runs, artifacts, sizes; clear tmp, remove output / input with dependents | M2 #11, #14 |
| Run block / run from here / cancel, SSE `block_run.updated` | M2 #13 |
| Browse folders (`GET /fs/browse` within the allow-list) and recent folders | new, small (F9/#167) |

## 12. Pull requests

| # | Content | Depends on |
|---|---|---|
| F1 | `StageFrame` (header, switcher, run controls, Settings tab host, stale banner) | M2 #13 |
| F2 | Runs and files tab (sizes, clear tmp, remove with dependents) | M2 #11, #14 |
| F3 | Data stage: Tasks tab moved from `data/` with job rows, stage, assignee, Annotate link | M1 #6, F1 |
| F4 | Images tab: project-wide grid, toolbar, selection bar, lightbox, Move to task | M4 #23 |
| F5 | Import tab: stepper form, new / existing task, plan line, check with thumbnails, progress, report | M4 #21, M3 #18 |
| F6 | Annotation import: report, class mapping, modes | M4 #22 |
| F7 | Trash dialog and delete for good (uses the shared delete dialog of stage-curation F3) | M3 #17 |

## 13. Reviewer checklist

- [ ] Common checklist of workflow-editor §11 (1440 / 1024 / 800 / 375, 320 px reflow, tokens, themes,
      en + pt, keyboard, screen reader, reduced motion, URL state).
- [ ] Two imports into new tasks, then one into an existing task: jobs continue at its end, numbered from 1.
- [ ] Import a COCO file into images already imported: report, mapping, Complete mode skips annotated images.
- [ ] Cancel an import mid-way: imported images stay, the task is not empty or is removed if empty.
- [ ] Move an item to trash, restore it into its job; delete for good shows the impact lines first.
- [ ] Stage switcher reaches every block by keyboard; Back returns to the canvas with the block selected.
- [ ] Runs and files: clearing tmp of a resumable run warns; removing an output lists its dependents.

## 14. Open questions

**Answers (2026-12-26).** Working proposals, open to review, unless a decision is named.

- **Q1** Default job size **50**; empty still allowed and means one job (decision 4).
- **Q2** Annotation files over annotated images default to **Complete (merge)**; Replace always makes a safety
  copy.
- **Q3** **Yes**, Move to task; new items go into new jobs at the end of the target.
- **Q4** **Yes**: one delete dialog with Move to trash (default) and Delete for good, both with the impact
  preview.
- **Q5** **An Import run with annotation files only** matches them by name across the project; no new task.

Still open:

- **Open question: should Import have a "for prediction only" option** that keeps its images out of the measure
  set and out of Annotate's queue? Working proposal: yes, off by default.
