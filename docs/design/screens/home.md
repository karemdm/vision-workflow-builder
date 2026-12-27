# Screen spec — Home (projects, new project, trash, storage, settings)

Status: **draft for review** (issue #172, pipeline redesign M0). Prepared with AI assistance; every decision
here needs human review before it becomes binding. It refines
[10-project-pipeline.md](../10-project-pipeline.md) §7.1 and decisions 1, 2, 12, 13, 14 and 21. Field anatomy,
dialogs, toasts, focus and the common checklist follow [workflow-editor.md](workflow-editor.md). The project
canvas, which a project opens on, is in [project-canvas.md](project-canvas.md).

Routes:

- `/` — **Projects** (home).
- `/projects/new` — **New project** (no template step).
- `/settings`, `/settings/devices`, `/settings/licences`, `/settings/storage`, `/settings/trash`,
  `/settings/health` — app settings sections. Trash and Storage live here, as in both source repos.
- `/p/<unknown id>` — the **project-not-found** page (#151).

## 0. Consolidation (2026-12-26)

After three rounds of panel review the pipeline spec was consolidated ([10](../10-project-pipeline.md) §0 decisions 22–29, [11](../11-delivery-plan.md), [12](../12-ui-conventions.md)). Where this spec disagrees with the points below, the points below win; the main contradictions are also fixed in place.

- **New project** has no template step; Create opens the empty canvas with first-run cards
  ([first-run.md](first-run.md), decision 24). Example data is one of those cards, not a Home item.
- **Delete** in the project menu is **Move to trash** ("Mover para a lixeira"); "Excluir" never appears in pt;
  Delete for good ("Apagar de vez") happens only in the Trash (decisions 21, 27).
- **Project settings** have their own screen at `/p/:pid/settings` ([project-settings.md](project-settings.md));
  Home `/settings` keeps the app-wide settings.
- Version 1 is single-user (decision 26): no owner or member columns.
- Sizes and spacing use the density tokens of [12](../12-ui-conventions.md) §3.

## 1. What exists today

Read from `main` (2026-12-26).

| Piece | Today |
|---|---|
| Projects page | `frontend/src/projects/ProjectsPage.tsx`: `PageHeader`, a toolbar with Sort (name, created, last changed), Order and "Show archived" selects above the list (`ProjectToolbar.tsx`), "New project" on its own row, a cursor-paged list of `ProjectCard`s (name link, a description kept **only in this browser**, two dates, Rename and Archive) |
| Empty state | "No projects yet. Start from a template or open the sample project." There is no sample project and no action for it (audit H2, a false promise, #148) |
| Loading | the text "Loading projects…" (audit K1) |
| Backend | `GET/POST /api/v1/projects`, `GET/PATCH /projects/{id}`, `POST …/archive`, `…/unarchive`, `GET/PUT …/classes`. `ProjectResponse` has `id, name, archived, created_at, updated_at` only: no counts, no size, no delete, no trash |
| New project | `NewProjectPage.tsx`: a four-step wizard as tabs (Basics, Template, Classes, Review) with a browser draft (`useWizardDraft.ts`) and a leave guard. The template step is retired by decision 1 (#142 starters move to the Predict sub-graph, §4 of 10-project-pipeline) |
| App settings | `appSettings` and `systemHealth` are placeholders (`navigation/pages.ts`); System health shows a primary "Check again" that does nothing (audit G4) |
| Activity | top-bar Activity button with a count, drawer and `/activity` page (`layout/ActivityDrawer.tsx`, `pages/ActivityPage.tsx`). Titles show raw kinds (audit A1, #149) |
| Unknown project id | `/p/<unknown>/data` shows the project shell with the id as the name (audit N3, #151) |

## 2. Goals and personas

**Goal**: see every project on this computer and how far each one is; start a new one in under a minute without
choosing a template; bring a project in or take it out as one package; delete safely (trash first) and see what
the workspace takes on disk, with buttons that free space.

| Persona | Need | Design answer |
|---|---|---|
| Newcomer (research student, first launch) | Know what to do first; never a dead end | Empty state with the three first steps (mirrors CL `ui.onboarding.*`) and one primary **New project**; after Create the empty canvas says "Start with Import" |
| Expert (CV engineer, many projects) | Find a project fast; see which ones run, wait for people or failed; free disk | Search, sortable columns, a **Pipeline** column with state words, a **Disk** column, a table that keeps scroll and sort, `Ctrl/⌘+K` switcher (#168) |
| Lab lead | Move a project to another machine, clean up | **Export project** / **Import project** package (activelabel); Trash with sizes; Storage with clear buttons |
| Keyboard / screen-reader user | Same power | A real table with `aria-sort` headers, named row menus, dialogs with focus return, polite announcements |

Not goals: user accounts and sharing, cloud storage, the project switcher itself (#168, which reuses the list
API here), the stage screens (#173).

## 3. Patterns mirrored from CL and activelabel (and other tools)

Decision 14: keep the sources' screen patterns unless the block model forces a change. Decision 13: take from
activelabel only what CL lacks.

| Pattern | Source (repo: file) | What we take | Deviation and why |
|---|---|---|---|
| Projects as a **table by default, tiles as an option**, remembered per browser; sort by column headers with `aria-sort`, a compact sort control on phones and in tiles; search over name, description and id kept for the tab; scroll kept on Back | CL `web/static/js/pages/projects.js`, `components/project-card.js`; activelabel `pages/projects.js`, `projects_table.js`, `projects_toolbar.js`, `projects_query.js` | All of it | Server-side search and cursor paging (03-architecture §4) instead of CL's client-side filter, so a workspace with thousands of projects still pages |
| Tile **cover**: a mosaic of the first images, decorative and hidden from screen readers | CL `components/project-cover.js` (2×2); activelabel `pages/projects.js` (three images, read a few at a time when in view) | CL's 2×2 mosaic, read when in view, at most 3 covers loading at once (activelabel `COVER_READS`) | — |
| Annotation **type chips** with counts that filter the list, shown only when two types or more exist | CL `pages/projects.js` `drawTypeChips` | Yes | — |
| Row columns: name, type, classes as colour dots with a total pill, counts, labelled share, current model, steps mini-bar, updated | CL `project-card.js`; activelabel `projects_table.js` (`DOTS_SHOWN` 8) | Name, types, classes dots, items, labelled share, updated | activelabel's **steps mini-bar** becomes a **Pipeline state** word (no fixed steps, decision 1). "Current model" is left out of the row (several Train blocks per project); it is in the canvas |
| Row **actions menu**: Open, Rename, Edit description, Export project, Settings, Delete (danger, last) | activelabel `pages/project_actions.js` `projectMenuItems` | Yes, plus **Archive** (built here, Q2) | — |
| **Delete → trash** with what goes with it (images, labels, tasks, versions, runs, models) and the size, refused while an activity of the project runs; toast with **Undo**; focus to the neighbour row | activelabel `shell/project_delete.js`, `shell/trash_undo.js`; CL `components/project-delete.js`, `components/delete-impact.js` | Impact list with counts and size (activelabel), Undo toast 10 s (CL `UNDO_MS`), focus to the neighbour (CL `focusAfterDelete`) | CL's "Also delete the trash copy" checkbox in the delete dialog is left out (Q7): deleting for good happens only in Trash, one path |
| **Trash** page: name, type, deleted date, **size**; Restore, Delete for good, Empty the trash; restore under a new name ("Name (2)") when the name is taken; search, pages and bulk select for long trashes | activelabel `pages/settings_trash.js`, `trash_list.js`; CL `components/trash-page.js`, `trash-restore.js` | activelabel's version, because CL shows no size ("Nothing here shows a size") and the issue asks for sizes | — |
| **Trash link** on the projects page only when the trash holds something: "Trash (3)" | CL `pages/projects.js` (`#projects-trash`); activelabel `shell/trash_undo.js` `trashLink` | Yes | — |
| **Storage**: data folder with Copy path, caches each with a Clear button that asks and is refused while an activity runs, the setting to clear unused weights after each learning, the trash last | CL `components/storage-card.js`; activelabel `cv/project/storage.js` (sizes by category, remove checkpoints and export zips, delete old runs) | CL's layout and rules, with activelabel's sizes by category | Adds the block-run categories of decision 12 (inputs, outputs, temporary files) |
| **Settings** as sections in a side list (tabs on a phone), the section kept per browser | CL `components/settings-sections.js` (General, Shortcuts, Templates, Components, Storage, Trash); activelabel `pages/settings.js` | Sections General, Devices, Licences and downloads, Storage, Trash, System health | "Templates" is left out (decision 1) |
| **Project package** export (an activity, then a download) and import (zip checked for format version, paths and size; new id; opens the new project) | activelabel `cv/project/package_export.js`, `pages/package_import.js`; CL `components/archive-panel.js` | activelabel's flow, CL's "the end of a job is said once" | — |
| **Empty state** "Get started in 3 steps" with one primary action | CL `ui.onboarding.*` in `i18n/en.json`; activelabel `cv/project/overview_checklist.js` | CL's three steps, reworded for blocks | No example project until one ships (Q3; audit H2) |
| **Damaged folders** listed apart with "Move to trash" | CL `components/damaged-folders.js` | Yes, as a quiet warning section (Q8) | — |
| Other tools | CVAT projects page (preview image and progress per row), Label Studio project list (cards with counts), Roboflow workspace (projects grid with type and image count) — public docs, links in audit-2026-12 §7 | Counts and a cover per project are the norm; we keep the table first for experts | — |

## 4. Layout

Page template of #153: one title row with the actions slot on the right; tables use the full width up to
`--page-max-w` (1600 px), not the reading measure; no toolbar before the content when there is nothing to sort
(audit H3, L2).

### 4.1 Desktop (≥ 1024 px): Projects

```
┌ Top bar ──────────────────────────────────────────────────── [⌘K Search projects] [Activity 2] [☰] ┐
├────┬───────────────────────────────────────────────────────────────────────────────────────────────┤
│ S  │ Projects                       Trash (3)   [⇪ Import project]   [ + New project ]             │ title + actions
│ i  │ 2 running · 1 waiting for people · 1 failed — Open Activity    Disk: 41.2 GB used · 120 GB free │ workspace strip
│ d  ├───────────────────────────────────────────────────────────────────────────────────────────────┤
│ e  │ [Search projects…        ]  [All 12] [Detection 7] [Classification 4] [Segmentation 1]  [☷|▦] │ toolbar
│ b  │ ┌──────────────────────────┬────────────┬─────────┬────────┬──────┬──────────┬──────────────┬─────────┬─────┬───┐
│ a  │ │ Name ▲                   │ Types      │ Classes │ Items  │Tasks │ Labelled │ Pipeline     │ Updated │Disk │   │
│ r  │ ├──────────────────────────┼────────────┼─────────┼────────┼──────┼──────────┼──────────────┼─────────┼─────┼───┤
│    │ │ Street scenes            │ ▣ Detection│ ●●●● 6  │ 12,400 │  4   │ 38 % ▓░░ │ ◌ Running 2  │ 10:42   │4.1GB│ ⋯ │
│    │ │ Leaf disease             │ ▦ Classif. │ ●●● 3   │  2,180 │  2   │ 91 % ▓▓▓ │ 👤 Waiting   │ Mon     │ 820M│ ⋯ │
│    │ │ PCB defects              │ ▣ Det, ◧ Seg│ ●● 2   │    610 │  1   │  0 %     │ ✕ Failed     │ 12 Dec  │ 1.3G│ ⋯ │
│    │ │ Empty test               │ ▣ Detection│ —       │      0 │  0   │  —       │ – Never run  │ 11 Dec  │  0 B│ ⋯ │
│    │ └──────────────────────────┴────────────┴─────────┴────────┴──────┴──────────┴──────────────┴─────────┴─────┴───┘
│    │ 12 projects                                                  ‹ Previous   Next ›             │ CursorPager
│    │ ⚠ 1 folder cannot be opened as a project ▸                                                    │ damaged (rare)
└────┴───────────────────────────────────────────────────────────────────────────────────────────────┘
```

- **Title row**: "Projects"; actions slot: **Trash (n)** link (only when n > 0), **Import project** (secondary),
  **New project** (primary, the only primary of the page).
- **Workspace strip** (one line, `--text-sm`, `--text-2`): activity counts from the queue (running, waiting for
  people, failed in the last 24 h), each a link to `/activity?status=…`; disk used by the workspace and free on its
  drive, a link to `/settings/storage`. Hidden on first launch with no project.
- **Toolbar**: search (debounced 250 ms, in the URL as `q`), type chips (only with two types or more), view switch
  List / Tiles (`aria-pressed`). Sort lives in the column headers; "Show archived" moves into a **Filter** menu
  with one item, so the first row is not a wall of selects (audit H3; second opinion: a compact control at every
  size instead of hiding it).
- **Table columns**:
  - **Name**: link to the canvas (`/p/:pid`), description under it in `--text-2` one line (stored on the server,
    §10 B1, not in the browser; audit T1), an "Archived" badge when archived.
  - **Types**: annotation types as tags with icon and word (CL type tags).
  - **Classes**: up to 8 colour dots plus the count (activelabel); dots are decorative, the count is the text.
  - **Items**, **Tasks**: integers, `tabular-nums`. Video frames count as items; the tooltip says "of which 1,800
    video frames".
  - **Labelled**: share of active items with at least one human, corrected or confirmed label (provenance rule of
    10-project-pipeline §2.4; suggestions never count), as "38 %" plus a 48 px bar (decorative).
  - **Pipeline**: the project's pipeline state (§5.2), icon + word, never colour alone.
  - **Updated**: last activity of the project (a save, an import, a block run, a label), relative for 7 days, then
    a date; full time in the tooltip.
  - **Disk**: bytes of `projects/<pid>/` plus blobs only this project uses (10-project-pipeline §6.4), `Intl`
    unit formatting ("4.1 GB", audit T2). "—" while it is being measured.
  - **Actions** `⋯` menu: Open · Rename · Edit description · Export project · Project settings · Archive ·
    separator · **Delete** (danger). Archived rows: Open (read-only) · Unarchive · Delete.
- The whole row is not a link (the menu and links inside it must stay separate targets); the name is the link.
- Pager: `CursorPager`, 50 rows per page; total "12 projects" (or "More than 1,000 projects" when estimated).

### 4.2 Desktop: Tiles

Grid of 280 px tiles (`repeat(auto-fill, minmax(280px, 1fr))`): cover 2×2 (16:9, `--bg-surface-2` behind,
decorative), name, types tags, one line "12,400 items · 4 tasks · 38 % labelled", pipeline state chip, updated
and disk, `⋯` menu top-right. Same data and order as the table; a compact **Sort** menu replaces the headers.

### 4.3 Tablet (640–1023 px)

Sidebar collapsed to icons (existing rule). Title row wraps: actions on a second line, New project keeps the
primary style. Table hides Tasks and Disk (they stay in the row's tooltip and in Tiles); tiles are the default
below 800 px unless the person chose List.

### 4.4 Phone (≤ 639 px)

Bottom bar (Projects, Activity, Settings, More). One column of compact cards (no cover): name, types, "12,400
items · 38 % labelled", pipeline chip, `⋯`. **New project** is a full-width primary button under the title;
Import project and Trash go into the title's `⋯` menu. Search full width; type chips scroll sideways with a
fade cue; Sort is a menu. The workspace strip becomes two lines.

### 4.5 New project (`/projects/new`)

No template step (decision 1). Proposal (Q1): **one page** with three sections, as both sources do
(activelabel `templates/new_project.html`, CL `components/project-dialogs.js` `newProjectDialog`), reusing
today's `BasicsStep` and `ClassesStep` as sections and the `FormFooter` of #152 (fixed position, never moves):

```
┌ ‹ Projects   New project ─────────────────────────────────────────────────────────────┐
│ Name *            [ Street scenes                              ]  12 / 80              │
│ Description       [ Cameras on Main St., day and night         ]                       │
│ What will you annotate? *  (choose one or more)                                       │
│   [☑ ▣ Detection: boxes]  [☐ ◧ Instance segmentation: polygons and masks]             │
│   [☐ ▦ Classification: one label per image]  [☐ ◩ Semantic segmentation]              │
│   [☐ ⌖ Keypoints]  [☐ ◎ Anomaly: normal or not]                                        │
│ Classes           [ vehicle × ] [ person × ] [ add a class… ]   You can add more later │
│                                                                                       │
├───────────────────────────────────────────────────────────────────────────────────────┤
│ Next: an empty canvas. Start it with an Import block.          Cancel  [ Create ]     │ FormFooter
└───────────────────────────────────────────────────────────────────────────────────────┘
```

- **Annotation types**: CL `components/project-types.js` / `type-card.js` cards, multi-select, at least one;
  only types whose annotation tools exist are listed (no "coming soon" cards, #148; CL "only the types that
  exist can be added").
- **Classes**: optional here, chips with Enter to add (today's `ClassesStep`, activelabel `classes-field`);
  classification needs two classes before training, which is the Train block's rule, not this form's.
- Name checked while typing with the server rules (CL `project-dialogs.js` `watchFields`); `name_taken` from the
  server goes under the field.
- **Create** → `POST /projects` (with types and description, §10 B1) then `PUT …/classes` when classes were given,
  as today's `useCreateProject.ts`. On success: toast "Project "Street scenes" created." (CL
  `ui.project.created_toast`, audit N2) and the canvas opens on its empty state. If the classes call fails after the
  project exists, the canvas opens with a warning toast "The project was created; the classes were not saved. Add
  them in Project settings." (no transient "already created" line, second opinion N2).
- Browser draft and leave guard stay (today's `useWizardDraft.ts`, `useLeaveGuard.ts`), one draft key.

### 4.6 Trash (`/settings/trash`)

```
┌ Settings ─────────┬─────────────────────────────────────────────────────────────────────────┐
│ General           │ Trash                                                                   │
│ Devices           │ A deleted project stays here with its data, inputs, outputs and         │
│ Licences          │ temporary files. Restore puts it back; Delete for good frees the space. │
│ Storage           │ 3 deleted projects · 6.8 GB                     [ Empty the trash ]      │
│ ▸ Trash (3)       │ [Search the trash…]                                                     │
│ System health     │ ☐ Old street set     ▣ Detection · deleted 12 Dec 10:42 · 5.1 GB         │
│                   │                                      [Restore] [Delete for good]        │
│                   │ ☐ Leaf pilot         ▦ Classification · deleted 3 Dec · 1.6 GB           │
│                   │                                      [Restore] [Delete for good]        │
│                   │ ‹ Previous   Next ›                                                      │
└───────────────────┴─────────────────────────────────────────────────────────────────────────┘
```

activelabel `settings_trash.js` as is: rows with name, types, deleted date, size; **Restore** (secondary),
**Delete for good** (danger outline); **Empty the trash** (danger outline) with the total size; search from 10
rows (`SEARCH_FROM`), pages of 20, row checkboxes for bulk Restore / Delete for good. A selection bar replaces
the summary line while rows are selected.

### 4.7 Storage (`/settings/storage`)

```
│ Storage                                                                                  │
│ Data folder  C:\Users\…\vision-workflow-builder            [Copy path]                   │
│ Drive: 41.2 GB used by the workspace · 120 GB free                                        │
│ ┌ What takes space ────────────────────────────────────────────────────────────────────┐ │
│ │ Projects (12)                          33.0 GB                                       │ │
│ │   Block outputs (models, exports, reports)  19.8 GB   kept                           │ │
│ │   Block inputs (frozen lists)               0.1 GB    kept                           │ │
│ │   Temporary files (checkpoints, scratch)    6.4 GB    [Clear temporary files…]       │ │
│ │   Images and videos (shared)                6.7 GB    kept while a project uses them │ │
│ │ Embeddings cache                        1.2 GB    rebuilt when needed [Clear…]       │ │
│ │ Model weights                           3.9 GB    2 not used by any version [Clear…] │ │
│ │ Thumbnails                              0.3 GB    rebuilt when needed [Clear…]       │ │
│ │ Trash (3 projects)                      6.8 GB    [Open Trash] [Empty the trash…]    │ │
│ └──────────────────────────────────────────────────────────────────────────────────────┘ │
│ ☐ Clear the temporary files of a block run after it finishes well (only when the queue    │
│   is idle). Off: a stopped training can resume from its checkpoint.                       │
```

A table with caption, category, size (`tabular-nums`, right aligned), what happens, action. Mirrors CL
`storage-card.js` (Copy path, every clear asks and is refused while an activity runs, the auto-clear setting) with
activelabel `cv/project/storage.js` sizes by category. Per-project sizes and per-run clears are on the canvas
results panel ([project-canvas.md](project-canvas.md) §6).

### 4.8 Settings sections (summary)

| Section | Content | Source |
|---|---|---|
| General | Language, theme, contrast (today's App menu items, repeated here), "Open the last project on launch" off | CL settings General; activelabel `pages/settings.js` |
| Devices | CPU, GPUs with memory, which queues use them (`GET /system/devices`, exists) | CL `ml/envs/devices.py` |
| Licences and downloads | Accepted licences (e.g. Ultralytics AGPL-3.0, decision 20) with date and **Withdraw**; weights consent per family with size and licence, **Withdraw** | activelabel `training/environment/licences.py`; CL `ml/catalog/weights.py` |
| Storage | §4.7 | CL, activelabel |
| Trash | §4.6 | activelabel, CL |
| System health | existing route; its dead "Check again" goes (G4) until checks exist | — |

Each section is a short page; the side list is `role="tablist"` vertical (CL `settings-sections.js`), a
horizontal scrolling tab row on phones; the section is in the URL.

### 4.9 Project not found (`/p/<unknown id>/…`)

The project loader answers 404 → a full page in the app layout (not the project shell): icon, "This project does
not exist." / "It may have been deleted. Look in the Trash, or go back to your projects." **Go to projects**
(primary) · **Open Trash** (only when the trash has a project with that id: "This project is in the Trash.
**Restore**"). Mirrors the existing 404 page (audit "good") and fixes N3 (#151).

## 5. States

### 5.1 Projects page

| State | What shows |
|---|---|
| Loading | skeleton rows (5) or tiles (6), toolbar disabled, `aria-busy` on the list (audit K1, #156) |
| First launch, no project | strip and toolbar hidden; page-size `EmptyState` with the three steps (§8 `home.onboarding.*`) and **Create my first project** (primary) and **Import a project package** (link-style); no sample-project promise (Q3) |
| No project matches the search | "No project matches "{query}"." **Clear the search** (CL `ui.projects.no_match`) |
| Only archived projects | "All projects are archived." **Show archived** |
| Load error | inline danger notice with the translated message and **Try again**; strip hidden |
| Cursor rejected | back to the first page with the notice (today's `useFirstPageFallback`) |
| A project was just created, renamed or restored | its row highlighted once (`is-new`, CL) and focused |
| A project was just deleted | it leaves the list; focus to the neighbour row; toast "Project "{name}" moved to the Trash." **Undo** (10 s, stays while focused) |
| A package import runs | a card above the list "Importing "street.vwbpkg"… 40 %" with Cancel, following the activity; on end the list reloads and the new project is highlighted, said once (CL `archive-panel.js`) |
| Disk still measuring | "—" in Disk with the tooltip "Measuring…"; the strip says "Measuring disk use…" |
| Offline / server stopped | the existing global reconnect banner; actions disabled with the reason |

### 5.2 Pipeline state word (row and tile)

Summed from the project's block states (project-canvas §5): the first that applies wins.

| State | Icon + word (en / pt) | When |
|---|---|---|
| Failed | ✕ Failed / Falhou | the last pipeline or block run of any block failed and was not re-run |
| Running n | ◌ Running 2 / Em execução 2 | n blocks queued or running (static icon under reduced motion) |
| Waiting for people | 👤 Waiting for people / Aguardando pessoas | a human block (Review, Annotate) is open with work left |
| Stale | ↻ Needs a run / Precisa executar | at least one block is stale |
| Up to date | ✓ Up to date / Atualizado | every block ran and is up to date |
| Never run | – Never run / Nunca executado | no block ran (or the canvas is empty: "Empty canvas" / "Canvas vazio") |

The icon set is the one `StatusBadge` map of #155, shared with the canvas.

### 5.3 Delete dialog

```
Delete project "Street scenes"?
It moves to the Trash with 12,400 images, 31,000 labels, 4 tasks, 7 block runs and 2 models (4.1 GB).
You can restore it from the Trash until the Trash is emptied.
                                                       Cancel   [ Delete project ]
```

- `GET /projects/{pid}/delete-impact` first (§10, M2 item 8). Only non-zero counts are listed (activelabel
  `deleteText`). Export zips of the project are part of its outputs and go with it.
- An activity of the project running or waiting: the danger button is disabled and the reason shows: "An
  activity of this project is running (Train 2). Cancel it in Activity first." with an **Open Activity** link
  (activelabel `busyText`, CL `delete-impact.js`).
- Danger button last, Cancel first and focused (destructive dialogs focus the safe action).

### 5.4 Trash

| State | What shows |
|---|---|
| Empty | "The trash is empty." (no Empty button) |
| Restore, name free | toast "Project "{name}" restored." **Open project** |
| Restore, name taken | dialog "Restore under another name" with "Name (2)" proposed and selected (activelabel `freeName`, CL `trash-restore.js`) |
| Delete for good | confirm "Delete "{name}" for good?" "Its data, block inputs, outputs and temporary files (5.1 GB) are deleted, with the images no other project uses. This cannot be undone." Type the name to confirm (activelabel `delete.type_to_confirm`); **Delete for good** |
| Empty the trash | confirm with count and total size; type the count to confirm when more than one (activelabel `requireText`) |
| An activity runs | Delete for good and Empty are disabled with "An activity is running. Wait for it to finish to delete for good; you can restore now." (CL `ui.trash.busy`) |
| Bulk delete progress | "Deleting 3 of 7…" in the status line, then a toast |

### 5.5 Storage

Loading skeleton rows; each Clear asks ("Clear the embeddings cache? 1.2 GB. It is rebuilt when a block needs it.
An activity running now refuses this."), shows busy, then a toast "Freed 1.2 GB." (activelabel
`storage.*_done`). A failed read shows "Could not read the storage." **Try again**.

## 6. Interactions

1. **Open a project**: the name link (Enter) or the menu's Open → `/p/:pid` (the canvas). The project is added
   to the recents used by the switcher (#168; activelabel `shell/project_switcher.js` `RECENT_KEY`, five
   recents).
2. **Search, filter, sort, view**: every change writes the URL (`q`, `type`, `sort`, `order`, `archived`,
   `view`, `cursor`) with `replace`, so Back leaves the page instead of undoing keystrokes; the view (List /
   Tiles) is also remembered per browser (CL `projects_view`). Changing any of them resets the cursor.
3. **Rename / Edit description**: today's dialogs (`ProjectDialogs.tsx`), now saving the description on the
   server.
4. **Export project**: a dialog with what goes in: always the project, classes, tasks, jobs, items with their
   files, labels with provenance, pipeline versions; options "Model versions (1.9 GB)" and "Block outputs
   (exports, reports; 2.3 GB)", both on; temporary files never (Q4). **Export** queues an `io` activity; the
   Activity entry says "Export project · Street scenes"; when done the browser downloads
   `street-scenes.vwbpkg` (a zip) and a toast says so once.
5. **Import project**: a dialog with a file picker (activelabel `pages/package_import.js`); the server checks
   format version, paths and size; the project gets a new id and, when the name is taken, "Name (2)". Errors keep
   the dialog open with the message (CL `error.archive_*` wording: damaged, newer format, not a package).
6. **Archive / Unarchive**: today's dialogs; Archive uses a secondary button, not danger (audit K3).
7. **Delete**: §5.3 → trash; Undo in the toast restores (with the rename dialog if needed).
8. **Workspace strip links**: counts open `/activity` filtered; disk opens Storage.

## 7. Keyboard and screen reader

- Landmarks: banner, navigation (sidebar), main with `h1` "Projects", `h2` "Project list" (visually hidden), the
  table with `caption` "Projects, sorted by {column}, {direction}".
- Column headers are buttons inside `th` with `aria-sort` (CL `drawSortControls`); the row menu button is named
  "Actions for {name}" (activelabel `projects.actions`); menu items are a `menu` with arrow keys, Home/End, Esc
  returns focus to the button.
- Type chips are toggle buttons (`aria-pressed`) in a group named "Show projects of one type".
- `/` focuses the search when focus is not in a field (CL); `Ctrl/⌘+K` opens the switcher (#168).
- Live region (polite): result counts after a search settles ("4 of 12 projects"), delete and restore results,
  import end (once). Nothing announces on every keystroke.
- Tiles are a `list` of `article`s; the cover is `aria-hidden`; the name link is the first focus stop.
- Trash rows: checkbox named "Select {name}"; Restore and Delete for good buttons named "Restore {name}" /
  "Delete {name} for good" (activelabel `trash.restore_named`).
- Storage table: real `table` with caption; each Clear button named "Clear {category}".
- Focus after delete goes to the neighbour row's name link, else the search (CL `focusAfterDelete`).
- Contrast: the muted text of the strip and descriptions uses the corrected muted role of #150 (≥ 4.5:1 on
  `--bg-canvas`); row hover/selection uses an accent outline, not `--bg-selected` alone (C3).

## 8. Copy (en / pt)

pt keeps English technical terms (pipeline, workflow, embedding, cache, checkpoint, GPU, CPU) and says "bloco".
**task** and **job** stay in English in pt, as the decisions write them ("separar em tasks e jobs"), which
settles #157 item 3 (Q6). Keys under `home.*`, `newProject.*`, `trash.*`, `storage.*`, `settings.*`; ICU
plurals; sizes via `Intl.NumberFormat` with `unit: "byte"` scaled (B, kB, MB, GB).

| Key | en | pt |
|---|---|---|
| `home.title` | Projects | Projetos |
| `home.new` | New project | Novo projeto |
| `home.import` | Import project | Importar projeto |
| `home.trashLink` | Trash ({count}) | Lixeira ({count}) |
| `home.strip.running` | {count, plural, one {# running} other {# running}} | {count, plural, one {# em execução} other {# em execução}} |
| `home.strip.waiting` | {count} waiting for people | {count} aguardando pessoas |
| `home.strip.failed` | {count} failed | {count} com falha |
| `home.strip.openActivity` | Open Activity | Abrir Atividades |
| `home.strip.disk` | Disk: {used} used · {free} free | Disco: {used} usados · {free} livres |
| `home.strip.measuring` | Measuring disk use… | Medindo o uso do disco… |
| `home.search` | Search projects… | Buscar projetos… |
| `home.types` | Show projects of one type | Mostrar projetos de um tipo |
| `home.typeAll` | All | Todos |
| `home.view.list` / `tiles` | List · Tiles | Lista · Cartões ("blocos" is kept for pipeline blocks) |
| `home.filter` | Filter | Filtrar |
| `home.showArchived` | Show archived projects | Mostrar projetos arquivados |
| `home.col.name` / `types` / `classes` / `items` / `tasks` / `labelled` / `pipeline` / `updated` / `disk` / `actions` | Name · Types · Classes · Items · Tasks · Labelled · Pipeline · Updated · Disk · Actions | Nome · Tipos · Classes · Itens · Tasks · Rotulados · Pipeline · Atualizado · Disco · Ações |
| `home.caption` | Projects, sorted by {column}, {direction} | Projetos, ordenados por {column}, {direction} |
| `home.count` | {count, plural, one {# project} other {# projects}} | {count, plural, one {# projeto} other {# projetos}} |
| `home.countFound` | {shown} of {count} projects | {shown} de {count} projetos |
| `home.noMatch` | No project matches "{query}". | Nenhum projeto corresponde a "{query}". |
| `home.clearSearch` | Clear the search | Limpar a busca |
| `home.allArchived` | All projects are archived. | Todos os projetos estão arquivados. |
| `home.loadError` | Could not load the projects. | Não foi possível carregar os projetos. |
| `home.retry` | Try again | Tentar de novo |
| `home.framesTooltip` | of which {count} video frames | dos quais {count} quadros de vídeo |
| `home.measuringTooltip` | Measuring… | Medindo… |
| `home.actions` | Actions for {name} | Ações de {name} |
| `home.menu.open` / `rename` / `description` / `export` / `settings` / `archive` / `unarchive` / `delete` | Open · Rename · Edit description · Export project · Project settings · Archive · Unarchive · Delete | Abrir · Renomear · Editar descrição · Exportar projeto · Configurações do projeto · Arquivar · Desarquivar · Mover para a lixeira |
| `home.archivedBadge` | Archived | Arquivado |
| `home.pipeline.failed` / `running` / `waiting` / `stale` / `upToDate` / `neverRun` / `empty` | Failed · Running {count} · Waiting for people · Needs a run · Up to date · Never run · Empty canvas | Falhou · Em execução {count} · Aguardando pessoas · Precisa executar · Atualizado · Nunca executado · Canvas vazio |
| `home.onboarding.title` | Get started in 3 steps | Comece em 3 passos |
| `home.onboarding.one` | Create a project. Name it and choose what you will annotate. | Crie um projeto. Dê um nome e escolha o que vai anotar. |
| `home.onboarding.two` | Add an Import block. Bring images, videos or a labelled dataset into tasks and jobs. | Adicione um bloco Importar. Traga imagens, vídeos ou um dataset rotulado para tasks e jobs. |
| `home.onboarding.three` | Link the next blocks. Curate, annotate, train: you choose the order. | Ligue os próximos blocos. Faça curadoria, anote, treine: você escolhe a ordem. |
| `home.onboarding.create` | Create my first project | Criar meu primeiro projeto |
| `home.onboarding.import` | Import a project package | Importar um pacote de projeto |
| `home.deleted` | Project "{name}" moved to the Trash. | Projeto "{name}" movido para a Lixeira. |
| `home.undo` | Undo | Desfazer |
| `home.importing` | Importing "{file}"… {percent} % | Importando "{file}"… {percent} % |
| `home.imported` | Project "{name}" imported. | Projeto "{name}" importado. |
| `home.damaged.title` | {count, plural, one {# folder cannot be opened as a project} other {# folders cannot be opened as projects}} | {count, plural, one {# pasta não pode ser aberta como projeto} other {# pastas não podem ser abertas como projetos}} |
| `delete.title` | Move project "{name}" to the trash? | Mover o projeto "{name}" para a lixeira? |
| `delete.body` | It moves to the Trash with {items} ({size}). | Ele vai para a Lixeira com {items} ({size}). |
| `delete.recover` | You can restore it from the Trash until the Trash is emptied. | Você pode restaurá-lo da Lixeira até que a Lixeira seja esvaziada. |
| `delete.busy` | An activity of this project is running ({name}). Cancel it in Activity first. | Uma atividade deste projeto está em execução ({name}). Cancele-a em Atividades primeiro. |
| `delete.confirm` | Move to trash | Mover para a lixeira |
| `delete.n.images` / `labels` / `tasks` / `runs` / `models` | {count, plural, one {# image} other {# images}} · … labels · … tasks · … block runs · … models | {count, plural, one {# imagem} other {# imagens}} · … rótulos · … tasks · … execuções de bloco · … modelos |
| `newProject.title` | New project | Novo projeto |
| `newProject.name` / `description` | Name · Description | Nome · Descrição |
| `newProject.types` | What will you annotate? | O que você vai anotar? |
| `newProject.typesHint` | Choose one or more. | Escolha um ou mais. |
| `newProject.classes` | Classes | Classes |
| `newProject.classesHint` | You can add more later. | Você pode adicionar mais depois. |
| `newProject.next` | Next: an empty canvas. Start it with an Import block. | Próximo: um canvas vazio. Comece com um bloco Importar. |
| `newProject.create` | Create | Criar |
| `newProject.created` | Project "{name}" created. | Projeto "{name}" criado. |
| `newProject.classesFailed` | The project was created; the classes were not saved. Add them in Project settings. | O projeto foi criado; as classes não foram salvas. Adicione-as nas Configurações do projeto. |
| `trash.title` | Trash | Lixeira |
| `trash.intro` | A deleted project stays here with its data, inputs, outputs and temporary files. Restore puts it back; Delete for good frees the space. | Um projeto na lixeira fica aqui com seus dados, entradas, saídas e arquivos temporários. Restaurar o traz de volta; Apagar de vez libera o espaço. |
| `trash.summary` | {count, plural, one {# deleted project} other {# deleted projects}} · {size} | {count, plural, one {# projeto na lixeira} other {# projetos na lixeira}} · {size} |
| `trash.deletedAt` | deleted {date} | movido para a lixeira em {date} |
| `trash.restore` / `restoreNamed` | Restore · Restore "{name}" | Restaurar · Restaurar "{name}" |
| `trash.delete` / `deleteNamed` | Delete for good · Delete "{name}" for good | Apagar de vez · Apagar "{name}" de vez |
| `trash.empty` | Empty the trash | Esvaziar a lixeira |
| `trash.none` | The trash is empty. | A lixeira está vazia. |
| `trash.restored` | Project "{name}" restored. | Projeto "{name}" restaurado. |
| `trash.openProject` | Open project | Abrir projeto |
| `trash.rename.title` / `body` | Restore under another name · Another project is already called "{name}". Choose a name for the restored project. | Restaurar com outro nome · Outro projeto já se chama "{name}". Escolha um nome para o projeto restaurado. |
| `trash.confirmOne` | Its data, block inputs, outputs and temporary files ({size}) are deleted, with the images no other project uses. This cannot be undone. | Seus dados, entradas, saídas e arquivos temporários de blocos ({size}) são apagados, com as imagens que nenhum outro projeto usa. Isso não pode ser desfeito. |
| `trash.typeToConfirm` | Type the project name to confirm: {name} | Digite o nome do projeto para confirmar: {name} |
| `trash.busy` | An activity is running. Wait for it to finish to delete for good; you can restore now. | Uma atividade está em execução. Espere ela terminar para apagar de vez; restaurar já é possível. |
| `notFound.project.title` | This project does not exist. | Este projeto não existe. |
| `notFound.project.body` | It may have been deleted. Look in the Trash, or go back to your projects. | Ele pode ter sido movido para a lixeira. Procure na Lixeira ou volte aos seus projetos. |
| `notFound.project.inTrash` | This project is in the Trash. | Este projeto está na Lixeira. |
| `notFound.project.home` | Go to projects | Ir para projetos |
| `storage.title` | Storage | Armazenamento |
| `storage.dataFolder` / `copyPath` | Data folder · Copy path | Pasta de dados · Copiar caminho |
| `storage.drive` | Drive: {used} used by the workspace · {free} free | Disco: {used} usados pelo espaço de trabalho · {free} livres |
| `storage.cat.outputs` / `inputs` / `tmp` / `blobs` / `embeddings` / `weights` / `thumbnails` / `trash` | Block outputs (models, exports, reports) · Block inputs (frozen lists) · Temporary files (checkpoints, scratch) · Images and videos (shared) · Embeddings cache · Model weights · Thumbnails · Trash | Saídas de blocos (modelos, exportações, relatórios) · Entradas de blocos (listas congeladas) · Arquivos temporários (checkpoints, rascunhos) · Imagens e vídeos (compartilhados) · Cache de embeddings · Pesos de modelos · Miniaturas · Lixeira |
| `storage.clearTmp` | Clear temporary files… | Limpar arquivos temporários… |
| `storage.clearTmpBody` | Clear {size} of temporary files of every project? Stopped trainings will no longer resume from their checkpoint. An activity running now refuses this. | Limpar {size} de arquivos temporários de todos os projetos? Treinos parados não poderão mais continuar do checkpoint. Uma atividade em execução agora recusa isto. |
| `storage.rebuilt` | rebuilt when needed | refeito quando necessário |
| `storage.freed` | Freed {size}. | {size} liberados. |
| `storage.autoClear` | Clear the temporary files of a block run after it finishes well (only when the queue is idle). | Limpar os arquivos temporários de uma execução de bloco depois que ela termina bem (só com a fila parada). |
| `storage.autoClearHint` | Off: a stopped training can resume from its checkpoint. | Desligado: um treino parado pode continuar do checkpoint. |
| `settings.general` / `devices` / `licences` / `storage` / `trash` / `health` | General · Devices · Licences and downloads · Storage · Trash · System health | Geral · Dispositivos · Licenças e downloads · Armazenamento · Lixeira · Saúde do sistema |
| `settings.licences.withdraw` | Withdraw | Retirar aceite |
| `package.export.title` | Export project "{name}" | Exportar o projeto "{name}" |
| `package.export.models` / `outputs` | Model versions ({size}) · Block outputs: exports and reports ({size}) | Versões de modelos ({size}) · Saídas de blocos: exportações e relatórios ({size}) |
| `package.export.never` | Temporary files are never exported. | Arquivos temporários nunca são exportados. |
| `package.import.title` | Import project | Importar projeto |
| `package.import.choose` | Choose a project package (.vwbpkg) | Escolha um pacote de projeto (.vwbpkg) |
| activity `project.export` / `project.import` | Export project · {name} / Import project · {file} | Exportar projeto · {name} / Importar projeto · {file} |

## 9. Tokens

Only existing tokens, after #150 lands: `--bg-canvas` page, `--bg-surface` table and tiles, `--bg-surface-2`
behind covers, `--border` row lines, `--border-control` inputs, `--accent` links and selected chip outline,
status roles with `-soft` for state chips and banners, `--danger` for Delete and Empty, `--text-2` and the fixed
muted role for meta text, `--radius-md` tiles, `--space-2/3/4` rhythm, `--sidebar-w`/`--sidebar-w-collapsed`,
`--bottombar-h`, `--touch` targets on coarse pointers, `--dialog-w` dialogs, `--shadow-popover` menus,
`--dur-fast` `--ease-out` motion, `tabular-nums` for numbers. New: **`--page-max-w`** (1600 px) from #153 if it
has not landed. Class dots take colours from data, not tokens.

## 10. Backend needs

Every list is cursor paged with `{items, next_cursor, total, total_is_estimate}`. Paths are proposals; the final
names land with their issues.

From **M2** (#175, 10-project-pipeline §11 items 8-15):

| Need | Proposed endpoint | M2 item |
|---|---|---|
| Delete moves to trash | `DELETE /api/v1/projects/{pid}` → 200 `{trashed: {id, deleted_at, bytes}}`; `409 activity_running` with the activity | #175 item 8 (§11 #15) |
| What goes with it | `GET /projects/{pid}/delete-impact` → counts (images, labels, tasks, videos, block runs, models, exports), `bytes`, `busy: {activity_id, kind} \| null` | #175 item 8 |
| Trash list | `GET /api/v1/trash?q=&cursor=` → `{id, project_id, name, annotation_types, deleted_at, bytes}`, plus `total_bytes` | #175 item 8 |
| Restore | `POST /trash/{id}/restore` body `{name?}` → project; `409 name_taken` with `suggested` ("Name (2)") | #175 item 8 |
| Delete for good, empty | `DELETE /trash/{id}`, `DELETE /trash` → `{freed_bytes}`; `409 activity_running` | #175 item 8 (CL `purge.free_store`) |
| Pipeline state per project (for the row) | a `pipeline_state` field computed from block states | #175 item 5 (§11 #12) |
| Activity counts | existing `GET /activities?status=` totals; `waiting_for_people` from human block runs | #175 items 5-6 |

**Not in M2** (new backend issues proposed by this spec):

1. **B1 Project fields**: `description` and `annotation_types` stored on the project (POST/PATCH); the browser
   description seam (`projectMeta.ts`) is retired.
2. **B2 Project list summary and search**: `GET /projects?q=&type=&sort=&order=&archived=&cursor=` with
   `summary: {items, frames, tasks, classes: [{id, color}], labelled_share, pipeline_state, last_activity_at,
   bytes | null}`; `bytes` from a cached measure refreshed after runs and imports (never walked per request);
   sort keys add `items`, `labelled_share`, `last_activity_at`, `bytes`.
3. **B3 Workspace storage**: `GET /api/v1/storage` (data folder, drive used/free, categories with bytes) and
   `POST /storage/{kind}/clear` for `tmp`, `embeddings`, `weights_unused`, `thumbnails` (`409 activity_running`);
   setting `auto_clear_tmp` (CL `ml/core/caches.py`, `cleanup.py`, `auto_clear.py`; activelabel storage).
4. **B4 Project package**: `POST /projects/{pid}/export-package` (io activity, options `models`, `outputs`) and
   `GET /activities/{id}/package` (the zip); `POST /projects/import-package` (multipart, checks format version,
   paths, size) → io activity → new project (activelabel `workspace/package_export.py`, `pages/package_import.js`).
5. **B5 Damaged folders**: list project folders that cannot be read, with "move to trash" (CL
   `damaged-folders.js`), only if Q8 says yes.
6. **B6 Licences and consent lists**: read and withdraw accepted licences and weights consent (lands with M8).

## 11. Split into pull requests

Small, merged at once; review fixes go in the next PR.

| # | Content | Depends on |
|---|---|---|
| H-B1 | Project description and annotation types on the server | — |
| H-B2 | List summary, search and new sort keys | B1, M2 item 5 for `pipeline_state` (ships with `null` before) |
| H-F1 | Projects table and tiles, search, chips, header sort, Filter menu, skeleton, empty state with three steps, workspace strip (activity part), project-not-found page (#151) | H-B2 |
| H-F2 | New project as one page without the template step; retire the template step and the editor template dialog (§11 #51) | H-B1, Q1 |
| H-F3 | Delete to trash dialog with impact, Undo toast, Trash link; Trash page with sizes, restore with rename, delete for good, empty, bulk | M2 item 8 |
| H-B3 + H-F4 | Storage endpoint and clears; Storage page; disk part of the strip | M2 items 4 and 7 (run folders) |
| H-B4 + H-F5 | Project package export and import | M2 |
| H-F6 | Settings sections: General, Devices, Licences and downloads (read-only until M8), System health without dead controls | — |

## 12. Reviewer checklist (designer + UX/UI)

- [ ] The common checklist of workflow-editor §11 (1440/1024/800/375 px, 320 px reflow, tokens only, light/dark/high
      contrast, en + pt, keyboard, screen reader, reduced motion, URL state, one primary per region).
- [ ] No false facts or dead controls (#148): no sample-project promise, no "coming soon" cards, no button that
      does nothing.
- [ ] Newcomer: first launch → Create my first project → canvas with "Start with Import", mouse only and keyboard
      only, under one minute, no template question anywhere.
- [ ] Expert: find a project by search and by sort on Disk; the URL restores the list after refresh; Back returns to
      the same scroll.
- [ ] Two projects with the same type and similar names are told apart by name, description and counts; the row
      menu names the project.
- [ ] Pipeline state words match the canvas of each project (running, waiting for people, failed, stale).
- [ ] Delete → trash → Undo; delete with an activity running is refused with the reason; focus lands on the
      neighbour.
- [ ] Trash shows sizes; restore with a taken name proposes "Name (2)"; Delete for good and Empty ask, need typing
      and show the size; refused while an activity runs.
- [ ] Storage sizes add up to the drive line within rounding; each Clear asks, frees and reports the size.
- [ ] Unknown project id shows the not-found page, never the project shell (#151).
- [ ] Phone: the list, New project, Trash and Storage work; nothing scrolls sideways except the chip row.

## 13. Open questions

**Answers (2026-12-26).** Working proposals, open to review, unless a decision is named.

- **Q1** New project on **one page** (name, description, annotation types, classes), as both source repos.
- **Q2** **Keep Archive** next to the Trash (built, reversible, different from deleting).
- **Q3** Example data: settled by decision 24 as a **first-run card on the empty canvas**; Home's empty state
  does not mention it. Which dataset is still open ([10](../10-project-pipeline.md) §12.2).
- **Q4** A project package always holds data, labels and canvas versions; model versions and block outputs as
  options, both on; temporary files never.
- **Q5** The Trash **never empties itself**; the size is always shown.
- **Q6** pt keeps **"task" and "job"** in English.
- **Q7** Delete for good **only in the Trash** (decision 21).
- **Q8** Damaged project folders appear in a small warning section with Move to trash, only when one exists.

No question specific to this screen stays open.
