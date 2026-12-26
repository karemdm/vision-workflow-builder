# Screen spec — Workflow editor

Status: **draft for review** (issues #62, #63, #64). Prepared with AI assistance; every decision here
needs human review before it becomes binding. It refines [01-product.md](../01-product.md) (routes,
UX rules) and [02-workflow-engine.md](../02-workflow-engine.md) (ports, catalog, execution) for one
screen; where it adds something new it says so and why.

Route: `/p/:pid/workflow` (tab **Editor** of the *Workflow* page). Tabs: Editor · Versions · Test on a
sample (01-product §2).

## 1. Goals, users and the primary action

**Goal**: draw the project's pipeline as blocks connected by typed ports, see at once what is wrong
and why, check it on one real image, and save it as an immutable version — with the mouse, the
keyboard or a screen reader, without losing work.

| User | What they need here | Design answer |
|---|---|---|
| Newcomer | Not a blank canvas; understand what a block and a port are; never a cryptic error | Start from a template; blocks explained in the palette; issues in plain words with "Show me"; port names always written next to the port |
| Data scientist / CV researcher (expert) | Build and change fast; see outputs per block | Quick-add by typing (`/`), "Add after" auto-connect, keyboard connect, undo, test on a sample with thumbnails and timings per block |
| ML engineer | Reproducible versions, know what changed | Version picker, version number and note, content-hash-based "no changes" detection, read-only old versions |
| Screen-reader / keyboard-only user | The same power without a pointer | List view of the graph, port → target list, every canvas action in a menu and a shortcut |

**One primary button per region** (01-product §6). The primary action of the header changes with the
state:

| State | Primary button | Why |
|---|---|---|
| No version yet | **Start from a template** (in the empty state) | Newcomers must not face a blank canvas |
| Draft with changes, no issues | **Save version** | The work is ready to keep |
| Draft with changes and issues | **Save version** stays primary but opens the issues panel first (see §3.7) | Saving is allowed only for a valid graph; the click explains, never silently fails |
| No changes since the open version | **Test on a sample** (strip) — Save is a secondary, `aria-disabled` with the reason "No changes to save" | Nothing to save; the next useful step is to check the output |
| Read-only (archived, older version, phone) | none in the header; the banner holds the only action | Nothing can be edited |

## 2. Layout

Breakpoints are the ones in `styles/tokens.css` (phone ≤ 639 px, tablet 640–1023 px, desktop ≥ 1024 px).
The editor fills the main region (`.main`) below the page header and the tabs; the page itself does
not scroll, each region scrolls on its own.

### 2.1 Desktop (≥ 1024 px)

The app sidebar is collapsed to icons (`--sidebar-w-collapsed`) by default on this route below
1440 px, to give the canvas room; the user can expand it and the choice is remembered (existing
sidebar preference).

```
┌───────────────────────────────────────────────────────────────────────────────────────────┐
│ Top bar (app)                                                                             │
├────┬──────────────────────────────────────────────────────────────────────────────────────┤
│ S  │ Workflow                                      [Editor] [Versions] [Test on a sample] │ page header + tabs
│ i  ├──────────────────────────────────────────────────────────────────────────────────────┤
│ d  │ [Version 3 (latest) ▾]  ● Unsaved changes · ⚠ 2 issues   ↶ ↷  ⊞ Tidy up  ⤢ Fit  100% │ editor toolbar
│ e  │                                                [☰ List view]        [ Save version ] │
│ b  ├────────────┬───────────────────────────────────────────────────────┬─────────────────┤
│ a  │ PALETTE    │ CANVAS                                                │ INSPECTOR       │
│ r  │ [Search  /]│   ┌────────────┐      ┌──────────────┐                │ Detect          │
│    │ Input      │   │ Image      │●────▶│ Slice (SAHI) │■──┐            │ detect · v1     │
│    │  ▸ Image   │   └────────────┘      └──────────────┘   │            │ ─────────────── │
│    │ Pre-process│                        ┌─────────────┐   │            │ [Params][Output]│
│    │  ▸ Slice   │                   ┌───▶│ Detect   ⚠  │◀──┘            │ Model  [▾]      │
│    │ Models     │                   │    └─────────────┘                │ Score ≥ [0.25]  │
│    │  ▸ Detect  │                   …                                   │ help text…      │
│    │  …         │                                                       │                 │
│    │ 240 px     │                                                       │ 360 px          │
│    │            ├───────────────────────────────────────────────────────┴─────────────────┤
│    │            │ [Issues (2)] [Test on a sample]                                  ▾ hide │ bottom panel
│    │            │ ⚠ Detect — input "image" is not connected.             [Show me]        │ 200 px, resizable
│    │            │ ⚠ Crop — padding must be between 0 and 1.               [Show me]        │
└────┴────────────┴─────────────────────────────────────────────────────────────────────────┘
```

- **Palette** (left, `--palette-w` 240 px, collapsible to a 44 px rail with one "Add block" button).
- **Canvas** (centre): dot grid, nodes, edges; zoom 25 %–200 %; a floating zoom control bottom-left
  (−, %, +, Fit) duplicates the toolbar for pointer users near the canvas.
- **Inspector** (right, `--inspector-w` 360 px): the selected block, or the workflow summary when
  nothing is selected (block count, model blocks, version note). Collapsible; it opens by itself when
  a block is selected by keyboard or by "Show me".
- **Bottom panel** (200 px default, drag handle 120–50 % of the height, collapsible): tabs **Issues**
  and **Test on a sample**. It opens by itself on the first issue after an edit (not on load) and
  when a test starts.

### 2.2 Tablet (640–1023 px)

Editing works; side regions become overlays so the canvas keeps the width.

```
┌──────────────────────────────────────────────────────┐
│ Workflow                [Editor][Versions][Test]     │
├──────────────────────────────────────────────────────┤
│ [v3 ▾] ● Unsaved · ⚠ 2   ↶ ↷  [⋯ More]  [Save version]│  Tidy up, Fit, List view go in "More"
├──────────────────────────────────────────────────────┤
│ [+ Add block]                                        │
│            CANVAS (full width)                       │
│      ┌────────┐     ┌────────┐                       │
│      │ Image  │●──▶ │ Detect │                       │
│      └────────┘     └────────┘                       │
├──────────────────────────────────────────────────────┤
│ ⚠ 2 issues · ▶ Test on a sample                ▴ open│  collapsed bottom bar → opens as a sheet
└──────────────────────────────────────────────────────┘
 Palette  = left drawer  (Dialog variant "drawer", min(320px, 90vw)), opened by "+ Add block"
 Inspector = right drawer (Dialog variant "drawer", min(--drawer-w, 90vw)), opened by selecting a block
 Bottom panel = Dialog variant "sheet" (max 60 % height)
```

- Touch: dragging from a 12 px port is error-prone, so **tap a port → list of compatible targets**
  (the keyboard alternative of §4.2) is the main way to connect on touch; drag still works. Port hit
  areas grow to `--touch` (44 px) under `@media (pointer: coarse)`.
- Two-finger pinch zooms, one finger on empty canvas pans, long-press on a block selects it for
  multi-select.

### 2.3 Phone (≤ 639 px): read-only list

01-product §2 says the block editor is not editable on phones. The phone shows the **list view**
(the same component as the screen-reader list of §8.3), read-only:

```
┌──────────────────────────────┐
│ Workflow · Version 3 ▾       │
│ ⓘ Open on a larger screen to │
│   edit this workflow.        │
├──────────────────────────────┤
│ 1  Image          input      │
│    → Slice (SAHI)            │
│ 2  Slice (SAHI)   pre-process│
│    ← Image  → Detect         │
│ 3  Detect  ⚠ 1 issue   models│
│    ← Slice  → Stitch         │
│ …                            │
└──────────────────────────────┘
```

Each row expands (disclosure) to show its parameters as a read-only definition list. Test results,
when the URL carries a test run, show as the status word and time per row.

## 3. States

Every state uses the one pattern of 01-product §5 (icon + sentence + one action); loading uses
skeletons, never a spinner on an empty page.

### 3.1 No version yet (empty)

`GET …/workflow/versions/latest` answers `workflow_version_not_found`. The canvas region shows a
page-size `EmptyState`:

```
            ◇  This project has no workflow yet.
               Start from a template or build one block by block.
               [ Start from a template ]   Start with a blank canvas
```

- **Start from a template** opens a dialog (route `?dialog=template`) with the 8 `TemplateCard`s of
  the wizard (`projects/TemplateCard.tsx`, reused as is), Cancel · **Use template**. The template
  becomes an unsaved draft on the canvas (laid out by Tidy up), the palette and inspector appear,
  and a toast says "Template added. Check the blocks, then save the first version."
- **Start with a blank canvas** (link-style button) adds an *Image* input block connected to an *Output*
  block (decision for 63c, issue #63), not a lone input, so a newcomer cannot save a version 1 that produces
  nothing; it opens the palette, so the next step is visible ("Add the next block").
- Palette and inspector are hidden while empty, so the screen has one decision.

**How the first version is made** (issue #112 and the "Decisions for 63c" of issue #63; lands with the save flow of
#63c):

1. A template or the blank canvas (Input → Output) becomes an unsaved draft with no version. The editor never shows
   "version 0": the version picker and the Versions tab say "Draft (not saved) · no version yet"
   (`toolbar.draftNoVersion`).
2. The local draft of §3.5 keeps it with no base version; its restore banner has a no-base variant.
3. A template with a Detect block and no model lists "Choose a model" in the issues, with a link to Models; its toast
   says what is left. Whether the new-project wizard saves version 1 itself when the template is valid is decided
   with #66.
4. **Save version** (or Ctrl/⌘+S) opens the §3.8 dialog titled "Save version 1"; it warns when the workflow has no
   Output block. If another tab saved version 1 meanwhile, the §3.9 dialog offers "Save as version 2".
5. After the save the editor reloads as version 1 (latest). Importing a workflow file (JSON) can come later.

Implementation notes: the first save sends no `base_number`; a newer version answers `409 workflow_version_conflict`
with `latest_number`, and saving the same document as the latest answers 200.

Until #63c ships, the empty state has no actions and says so: "This project has no workflow yet.
Creating its first version in the editor is not available yet." (`empty.pending`; pt "Este projeto ainda não tem
workflow. Ainda não é possível criar a primeira versão no editor.").

### 3.2 Loading

Toolbar skeleton (version picker and buttons as grey bars), palette skeleton (6 rows), canvas
skeleton (3 node-sized rectangles joined by lines). `aria-busy="true"` on the editor region and a
polite live message "Loading the workflow…". After 10 s the message adds "This is taking longer than
usual."

### 3.3 Load error

`EmptyState` with the translated error code (never a status number or a path) and **Try again**.
Unknown block in an old version (`workflow_unknown_block`): the canvas still opens; the block is
drawn as a *missing block* node (dashed border, "Unknown block: name@version") and the issue is
listed; the version stays read-only until the block is removed.

### 3.4 Read-only

| Cause | Banner (top of the canvas, `info` tone) | Action |
|---|---|---|
| Archived project | "This project is archived. Unarchive it to edit the workflow." | Open Project settings |
| An older version open (`?v=2` and a newer one exists) | "You are looking at version 2. Version 3 is the latest." | **Edit from this version** (makes a draft from v2; saving creates v4) · Open latest |
| Phone | §2.3 | — |
| Server disconnected (01-product §5) | the global banner; the editor keeps the draft locally and disables Save with the reason | — |

Read-only means: palette hidden, nodes not draggable, ports not connectable, inspector fields shown
as read-only values (`readonly`, still focusable and readable, not `disabled` grey text), Delete and
editing shortcuts do nothing and announce "This workflow is read-only." once. Zoom, pan, select,
list view and test on a sample keep working (testing an older version is useful).

### 3.5 Unsaved changes, local draft and the leave guard

- Every edit updates a **local draft** in `localStorage`, key `vwb.workflowDraft.<projectId>` (one draft per
  project), with the base version number (`null` when the project has no version yet) and the time (adapted from
  `projects/wizardDraft.ts` / `useWizardDraft.ts`). It is written 300 ms after the last edit, and at once when the
  editor closes or the page is hidden (`pagehide`), so a reload never drops unsaved edits (issue #112 item 10).
  Read-only views neither offer nor write a draft; the version counts as read-only until the version list has loaded,
  so an older `?v=N` is never briefly editable and the banner cannot flash. Two tabs of the same project share one
  draft; the last write wins. A stored draft that is not JSON, has another shape or format, or
  is longer than 2 M characters is removed without a message; a full or blocked storage keeps the edits in memory and
  the editor works on. The toolbar shows "● Unsaved changes" and, after the write, "Draft kept on this device 10:42"
  as its tooltip/description (lands with the save toolbar of #63c). (01-product §3.4 calls this "autosave"; it is a
  device draft, not a server version.)
- On load, if a draft exists for this project: banner "You have unsaved changes from 10:42 (based on
  version 3)." **Restore** · Discard. With no base version: "You have unsaved changes from 10:42 (no version saved
  yet)." If its base is older than the latest version (or it has none and a version exists), the banner adds
  "Version 4 was saved since." Restore keeps base v3 (no automatic merge onto v4) and saving then
  goes through the conflict flow (§3.9). Restore is one step of the undo history ("restore the unsaved changes").
  Until Restore or Discard the editor is locked: every edit attempt (palette, quick add, keyboard, drop, connect,
  delete) is refused and announced, "Restore or discard the unsaved changes first." (`draft.answerFirst`), so no
  edit is made that the draft would not keep. The refusal is also shown as a warning toast with the same text, so a
  sighted mouse user sees why nothing happened, and a refused drag snaps the block back. After Restore or Discard the
  focus moves to the canvas (in the list view the toolbar's tab stop, or its first control), and after Restore the view fits the workflow, as after Tidy up. The time shows the date too when
  the draft is from another day (pt "guardadas às 10:42" / "guardadas em 25 de dez. de 2026, 10:42"). A draft equal
  to the open version is removed instead of offered.
- **Leave guard**: leaving the editor's route (sidebar, another page, Back) with unsaved changes opens a dialog
  (adapted from `projects/useLeaveGuard.ts`): "Leave the editor? Your changes are kept on this device and you can
  restore them later." Cancel · **Leave**. A change of the query alone (view, zoom, version picker) does not ask:
  the draft is written when the editor closes. Because the draft is kept, the guard is informative, not a data-loss
  warning. The browser's own `beforeunload` question (its text cannot be changed) is set only when something is
  really at risk: the last draft write failed (full or blocked storage), or a save is in flight (with §3.8). A reload
  with a safely written draft does not ask.
- The draft is deleted after a successful save, after Discard, and when the edits are undone back to the base
  version.

### 3.6 Validating (live)

- After each edit the editor waits 500 ms of quiet, then posts the current document to
  `POST …/workflow/validate`. Older answers are dropped (request counter). The toolbar status reads
  "Checking…" with a static icon (no spinner under reduced motion); the canvas stays fully usable.
- Instant client checks give feedback while dragging (kind compatibility, one connection per input,
  no cycle) from the block catalog; the server answer is authoritative and replaces them.
- Network error: status "Could not check — Try again" (button), Save stays available only after a
  successful check.

### 3.7 Invalid graph

Each `IssueResponse` has `code`, `node_id`, `edge_id`, `port`. Where it appears:

| Location | Look | Non-colour cue |
|---|---|---|
| Toolbar | "⚠ 2 issues" button (opens the Issues tab) | icon + count + word |
| Node | `--danger` 2 px border, ⚠ badge with the count in the title row | icon + number; `aria-describedby` to the messages |
| Port | ring around the port in `--danger` and the port label underlined with a wavy line | underline + icon in the tooltip |
| Edge | dashed `--danger` stroke with a ⚠ marker at its midpoint | dash pattern + marker |
| Inspector | the field with the problem shows the message under it (`FormField` error style); issues without a field are listed at the top of the Params tab | text |
| Issues panel | one row per issue: icon, **block title** (or "Workflow" when no node), message, **Show me** | text |

- **Show me** (and Enter on a row) selects the node or edge, pans/zooms to it (instant under
  reduced motion), opens the inspector and moves focus to the field or the port. The row stays
  selected so the user can return with F6.
- Messages are translated from `code` (see §7.4); the English `message` of the API is used only as a
  fallback for an unknown code, prefixed by the code.
- Issues are sorted in topological order of their node, then by code, so the list reads like the
  graph from left to right.
- Pressing **Save version** while issues exist does not save: it opens the Issues tab, focuses the
  first issue and announces "Fix 2 issues before saving." (The server stores any parsable document;
  the editor refuses invalid graphs so every saved version can run. See open question Q2.)

### 3.8 Saving

**Save version** opens the save dialog (route `/p/:pid/workflow?dialog=save`, so refresh keeps it):

```
 Save version 4
 A saved version never changes. Labels and models stay tied to the version they were made on.
 Note (optional)  [ Added a classifier after the crop            ]  0/500
                                                     Cancel  [ Save version ]
```

- While saving: the primary button shows "Saving…", is `aria-disabled`, the dialog cannot be closed
  by Esc (the request still finishes if the page changes).
- 201: dialog closes, toast "Version 4 saved.", picker shows "Version 4 (latest)", draft deleted.
- 200 (same content as the latest): toast "No changes since version 3. Nothing was saved."
- `project_archived`: dialog shows the error and switches the editor to read-only.
- `validation` (and any other failure): shows `save.failed` (or `errors.network`) in the dialog; nothing is lost.
- `workflow_invalid` (the server's own check found issues): shows `save.fixFirst` in the dialog.
- The note takes at most 500 characters (the server allows more); the counter is the field's hint. Enter in the
  note saves.
- Until live validation (§3.6) and the Issues tab land, **Save version** checks the graph with one
  `POST …/workflow/validate` before opening the dialog: with issues nothing opens, and `save.fixFirst` is announced and
  shown as a warning toast; when the check itself fails the dialog opens and the server checks again on save.
- Without unsaved changes **Save version** stays focusable but `aria-disabled`, its tooltip says
  `toolbar.saveNoChanges`, and pressing it (or Ctrl/⌘+S) announces the same text. With changes its tooltip names the
  shortcut (`toolbar.saveKeys`), and the toolbar shows "● Unsaved changes" after the version picker.
- After 200 or 201 the URL drops `dialog` and `v` (the saved version is the latest) and the focus goes to the
  canvas (in the list view the toolbar), because the saved version opens as a new editor.
- The impact preview of 01-product §3.4 (labels made stale, migrate/archive/discard) is added to this
  dialog when labels exist (phase 4); until then the dialog has no impact section.

### 3.9 Save conflict

Another tab or window saved a newer version after this draft started (`base` 3, latest 4). The save
request carries `base_number`; the server answers `workflow_version_conflict` (needs a small backend
change, see §10 and Q3). Dialog:

```
 Version 4 was saved while you were editing
 Your changes are still here. Saving now makes version 5 from your draft, and version 4 stays in the
 history.
                         Cancel   Open version 4 in a new tab   [ Save as version 5 ]
```

- `base_number` is the version the edits started from: the open version, or the base of a restored draft (§3.5),
  so a draft restored on top of a newer version meets this dialog too. The first save sends none.
- The dialog replaces the save dialog (same `?dialog=save`) and keeps the note. "Open version 4 in a new tab" is a
  link (`?v=4`, new tab), placed before Cancel by the shared `Dialog` footer. **Save as version 5** saves again with
  `base_number` 4; another conflict updates the numbers. Cancel keeps the edits and the draft.

### 3.10 Test on a sample (running, partial, failed)

See §5.3 for the node look and §6.3 for the strip. States of the strip:

| State | Strip shows | Nodes show |
|---|---|---|
| No item picked | "Pick an image to run the workflow on." **Pick an image** | — |
| Ready | item thumbnail, name, **Run test** (primary of the strip) | — |
| Queued | "Waiting in the GPU queue (2 ahead)" · Cancel | "Waiting" |
| Running | progress "3 of 7 blocks" · elapsed · Cancel | per block: Waiting → Running → Ran / Cached / Skipped / Failed |
| Done | "Finished in 2.4 s" · **Run again** · Pick another image | thumbnail + time on every block |
| Partial (a block failed) | "Stopped at Classify: the model could not load." Copy details · Run again | failed block in `danger`; downstream blocks "Not run" |
| Failed to start | translated error (e.g. no model for a slot) + action (Open Models) | — |
| Out of date | after any edit: "The workflow changed since this test." **Run again**; results stay visible, dimmed, with an "Out of date" badge | thumbnails dimmed with a badge |
| Cancelled | "Test cancelled." Run again | completed blocks keep their result |

The test also appears in the Activity drawer as an interactive-priority activity (01-product §4).

## 4. Interactions

### 4.1 Add a block

| Way | How |
|---|---|
| Drag from the palette | Drag a palette row onto the canvas; a ghost node follows; drop places it at the pointer (snapped to an 8 px grid). |
| Click / Enter in the palette | Adds the block at the centre of the view, moved to the nearest spot on a 24 px grid if the spot is taken, selects it and opens the inspector. A new block always keeps one grid step (24 px) from every other block, never flush against one. |
| Quick add (`/` or `A`) | Opens a command-style search (combobox + listbox) over all blocks with category and one-line purpose; Enter adds. Only the result list scrolls (Up on the first result wraps to the last), so the focused search always stays in view. |
| Add after (selected block) | With one block selected, the palette and quick add show "Add after Detect": the new block is placed to the right and **connected automatically when exactly one compatible port pair exists**; otherwise it is added unconnected and the connect list (§4.2) opens. Pattern from Node-RED quick-add. |
| Drop a wire on empty canvas | Releasing a connection drag on empty canvas opens quick add filtered to blocks with a compatible input; the chosen block is connected. |

Palette rows: icon, name, one-line purpose (1 line, ellipsis, full text in the tooltip), category
headings (Input, Pre-process, Models, Logic, Regions, Output; 02-workflow-engine §3). Search filters
names, purposes and port kinds ("detections" finds every block that takes or makes detections). Rows
of blocks that cannot run on this machine (GPU-only on CPU) show a "Needs GPU" badge with the reason
and still add (the issue explains). Blocks marked *catalog phase 2* are not listed. Rows of blocks the workflow
already holds as many of as it may (one Input, one Output) are disabled: muted text and icon, no hover, and a
visible neutral chip "Limit reached" (the reason is visible on touch, not only in the tooltip); a click or tap is
refused and the reason ("A workflow can have only one block of this type.") is announced.

### 4.2 Connect ports

**Pointer**: drag from an output port (or an input port, backwards). While dragging:

- compatible ports grow 1.5×, get a 2 px `--accent` ring and their label in bold;
- incompatible ports fade to 40 % opacity; hovering one shows the reason in a tooltip ("Classify
  needs crops or image; this is detections.");
- an input that is already connected shows "Replaces the current connection" in its tooltip;
  dropping there replaces it (one connection per input; `workflow_input_already_connected`);
- a drop that would create a cycle is refused with "This would make a loop.";
- adapters (`instances → detections`) are accepted and the edge carries a small "adapter" chip
  ("masks are dropped").

**Keyboard / touch alternative** (01-product §6, issue #63):

1. Focus a port (Tab into a node, then arrow keys move between its ports, §8.2) and press **Enter**
   (or tap the port).
2. A popover "Connect *detections* (Stitch) to…" lists **compatible ports of other blocks**, grouped
   by block in topological order, each as "Block title › port name (kind)". Already-connected
   targets say "replaces Detect › detections".
3. A toggle "Show the others (4)" lists incompatible ports, disabled, each with its reason, so the
   user learns why.
4. Enter connects, closes the popover, returns focus to the source port and announces "Connected
   Stitch detections to Class filter detections."
5. On a connected port the popover also lists its connections with **Disconnect**.

### 4.3 Select, multi-select, move

- Click selects; Shift+click (or Ctrl/⌘+click) adds or removes; drag on empty canvas with Shift draws
  a selection box (plain drag on empty canvas pans); Ctrl/⌘+A selects all; Esc clears.
- Selected nodes move with the pointer or with arrow keys (8 px, Shift+arrow 40 px). Moving writes
  `node.ui.position` only — it never changes results or cache keys (graph.py `ui`).
- With several blocks selected, the inspector shows "3 blocks selected" with Delete and Tidy up
  selection.

### 4.4 Delete

Delete / Backspace removes the selection (blocks with their edges, or edges). No confirmation —
undo is one key away; a toast "Deleted 2 blocks. Undo" with an **Undo** button (8 s, stays while
focused). Deleting the only input block is allowed and raises an issue.

### 4.5 Undo / redo

- Ctrl/⌘+Z, Ctrl/⌘+Shift+Z and Ctrl+Y; toolbar ↶ ↷ with the action in the tooltip ("Undo: connect
  Detect → Crop").
- History of the document, 100 steps, kept for the session (not in the local draft). A parameter
  typed in one field is one step (coalesced until the field loses focus; details in §6.1.4). Moves are one step per
  drag. Applying a template and Tidy up are one step each.
- Undo is not shown while read-only.

### 4.6 Tidy up (auto-layout)

Layered left-to-right layout (inputs left, outputs right, 80 px between layers, 24 px between rows),
applied to the selection or to everything. One undo step. Runs automatically only when a document
without positions is opened (templates, documents made outside the editor). Pattern from Roboflow's
"Arrange now"; we do **not** copy its "arrange automatically" mode, because blocks that move by
themselves while you edit break spatial memory and confuse screen magnifier users.

### 4.7 Zoom, pan and URL state

| State | URL query | History |
|---|---|---|
| Version open | `v=3` (absent = latest or the draft) | push |
| Zoom and view centre | `zoom=1.25&x=420&y=-80` (canvas coordinates, 2 decimals) | replace, written 300 ms after the last change |
| Selected block | `node=det` | replace |
| Bottom panel tab | `panel=issues\|test` (absent = closed) | replace |
| Test item | `item=<itemId>` | replace |
| List view | `view=list` | push |
| Dialogs | `dialog=save\|template` | push |

Refresh restores the screen; Back leaves the editor or closes a dialog instead of undoing pans. The view centre
is measured on the canvas's inner size (without its border, the area React Flow draws in), so a reload opens
exactly the same view and never drifts.
Zoom: Ctrl/⌘+wheel or pinch, `+`/`-`, `0` = 100 %, `1` = Fit. Pan: drag empty canvas, wheel/trackpad
scroll, Space+drag, or arrow keys when the canvas itself (not a node) has focus.

### 4.8 Minimap: no (v1)

Workflows here are small (templates have 2–9 blocks; a large cascade is about 15). At that size a
minimap repeats the canvas, costs ~180×120 px of the canvas, is a mouse-only control and adds one
more thing for newcomers. **Fit** (`1`), the list view and "Show me" cover navigation. Revisit if
real projects pass ~30 blocks (record it in the expert round).

## 5. Node anatomy

Fixed width `--node-w` (240 px); height grows with ports. All text uses existing type tokens.

```
┌──────────────────────────────────────────┐
│ ▣ Detect vehicles             ⚠ 1   v1   │  title (user-editable label; default = block name), issue badge, version badge
│ Detect · Models                          │  block type name · category (--text-2, --text-xs)
├──────────────────────────────────────────┤
│ ● image                  detections ■    │  inputs left, outputs right; label always visible
│ ◆ when (optional)                        │  optional ports say "optional"
├──────────────────────────────────────────┤
│ ┌──────────┐  ✓ Ran · 412 ms             │  after a test only: thumbnail 96×64, status word + icon, time
│ │ thumb    │  14 detections              │  one-line summary of the output
│ └──────────┘                             │
└──────────────────────────────────────────┘
```

- **Title**: the node's own label (editable in the inspector, default the translated block name),
  `--text-md` semibold, one line with ellipsis, full text in the tooltip.
- **Block type and category**: second line, `--text-xs`, `--text-2`. The category is left out when it says the
  same as the block type ("Input", not "Input · Input"; pt "Entrada", not "Entrada · Entrada").
- **Version badge**: `v1` neutral `Badge`; when a newer block version exists, `v1 ↑` with the
  tooltip "Version 2 of this block exists" (upgrading is a later feature; no button now).
- **Model slot** blocks show a small "classes: vehicle, person" line (first 2 + "+3") because the
  class set is what users label later.
- **Ports**: 12 px glyph on the node edge + the port name next to it, always visible (the name is
  the non-colour cue). Colour **and shape** come from the kind family:

| Family | Kinds | Shape | Token |
|---|---|---|---|
| Pixels | `image`, `tiles`, `crops` | circle ● | `--port-pixels` |
| Regions | `detections`, `instances` | square ■ | `--port-regions` |
| Maps and labels | `semantic_mask`, `classifications` | diamond ◆ | `--port-labels` |
| Values | `scalars`, `boolean` | triangle ▲ | `--port-values` |
| Report | `report` | bar ▬ | `--port-report` |

  A connected port is filled; an unconnected one is an outline. A required unconnected input shows
  the issue ring only after validation (not while building, to avoid shouting at newcomers).
  Port tooltip: "detections — boxes with class and score. Required." The exact kind is in the label
  and tooltip; the family only groups colour and shape, so 5 shapes stay distinguishable at 12 px.

- **Edges**: 2 px bezier, `--edge` colour, `--accent` when selected or when an end node is selected;
  arrowhead at the target. Edges are focusable (list of edges in tab order after nodes, §8.1).
- **Status during and after a test** (never colour alone):

| Status | Icon + word | Border | Extra |
|---|---|---|---|
| Waiting | ○ "Waiting" | default | — |
| Running | ◌ "Running" (spins only without reduced motion) | `--accent` | elapsed |
| Ran | ✓ "Ran" | `--success` | time, thumbnail, summary |
| Cached | ↺ "Cached" | `--info` | "from cache", original time in the tooltip |
| Skipped | ⤼ "Skipped" | dashed default | "by Condition: no vehicle" |
| Failed | ✕ "Failed" | `--danger` | message, Copy details in the inspector |
| Not run | – "Not run" | dotted, 60 % opacity | "after Classify failed" |

- **Selected**: `--focus-ring` 3 px outline at `--focus-offset` (same as every focus ring), and
  `--bg-selected` title row.
- **Missing block** (unknown type): dashed `--danger` border, "Unknown block: name@version".

## 6. Inspector and the test strip

### 6.1 Params form generated from the block's schema

This section is the spec of **63b** (§10). It extends the first draft with what the real catalog
(`GET /api/v1/blocks`, #80) returns today and says exactly what the form does.

#### 6.1.1 What the catalog gives, and what the frontend adds

Each `BlockType` carries `params_schema`: the pydantic JSON Schema of the block's params model
(`"type": "object"`, `"additionalProperties": false`, `properties` in declaration order, `default` and
bounds on each property, enums under `$defs` reached by `$ref`, an optional number as
`anyOf: [{number, minimum}, {null}]`). The schema has **no** `x-unit`, `x-widget`, `x-advanced` or i18n
keys, and its `title`s are generated English ("Iou Threshold"). So:

- **The schema stays the source of truth** for type, bounds (`minimum`, `maximum`,
  `exclusiveMinimum`, `exclusiveMaximum`, `maxLength`), default, nullability and enum values. The form
  never hard-codes a bound.
- **A frontend hint table** (`workflow/paramHints.ts`, keyed `"<type>@<version>.<param>"`) adds what
  the schema lacks: i18n keys of label and help, unit, arrow-key step, the "share" display (§6.1.3),
  the Advanced flag, the field order when it differs from the schema, the field group, and special
  widgets (model slot, class list). §6.1.11 lists every row for the 11 built-in blocks.
- **Unknown blocks or params** (a plugin, a newer block version) still get a form from the schema
  alone: label = schema `title`, no help, no unit, no Advanced, generic widgets. This is the fallback,
  never an error.
- Pressure to move hints into the backend (`json_schema_extra`) is noted as decision D1 (§6.1.12).

Schema shape → widget:

| Schema | Widget | Notes |
|---|---|---|
| `boolean` | checkbox, label right, help under the label | Commits on change |
| `integer` | text input `inputmode="numeric"`, unit suffix, ▲▼ stepper buttons | Whole numbers only |
| `number` | text input `inputmode="decimal"`, unit suffix, ▲▼ stepper buttons | Not `type="number"`: it ignores the locale (pt writes `0,25`), changes on wheel scroll and hides bad input |
| `number` shown as a share (hint `share`) | same, plus a live hint "= 25 %" under it | Value stays 0–1 in the document |
| `anyOf [number, null]` | number input whose empty value means "no limit" | Placeholder "No limit"; empty commits `null` |
| enum (`$ref` to a string enum) ≤ 5 values | radio group (`fieldset` + `legend`) | All built-in enums have 2 values |
| enum > 5 values | native `select` | Fallback, no built-in block needs it yet |
| `string` | text input, counter when `maxLength` | Only `detect.model_id` today, and it gets the model slot instead (§6.1.5) |
| `array` of `string` marked `classes` in the hints | class list (§6.1.6) | Class filter, Condition, Detect |
| `array` without hint | one text input of comma-separated values | Fallback |
| `object` | fieldset with legend, one level; deeper levels inside a closed "Advanced" disclosure | Fallback |

Numbers: the input accepts `.` and `,` as the decimal separator in both languages and shows the value
in the UI locale (`Intl.NumberFormat`, up to 3 decimals, no grouping). ▲▼ buttons and ↑/↓ keys add or
remove one step (Shift: 10 steps, clamped to the bounds); the buttons have `aria-label`
"Increase {label}" / "Decrease {label}" and are not in the tab order (the keys do the same). The wheel
never changes a value.

#### 6.1.2 Inspector anatomy (one block selected)

```
┌ INSPECTOR ─────────────────────────── ✕ ┐  360 px (--inspector-w)
│ Name  [ Detect vehicles             ]   │  node label (ui.label); empty = block name
│ ▣ Detect · Models · v1                  │  block, category, version (--text-xs, --text-2)
│ Finds objects with an imported ONNX…    │  block help (one sentence) · Learn more ↗
├─────────────────────────────────────────┤
│ [Params] [Output] [Ports]               │  Tabs component
├─────────────────────────────────────────┤
│ ⚠ 1 problem in this block               │  block issues with no field (if any), each with Show me
│                                         │
│ Model                                   │  model slot (§6.1.5)
│ [ yolo-vehicles · 12 MB          ▾ ]    │
│                                         │
│ Classes of this block (3)               │  class set (§6.1.6), only on model slots
│ 1 vehicle  2 person  3 bicycle  [+ Add] │
│                                         │
│ Classes to keep                         │  params.classes
│ (•) All classes of this block           │
│ ( ) Only these: ☐ vehicle ☐ person …    │
│                                         │
│ Minimum score            [ 0.25 ] ▲▼   │  field: label above, input full width
│ = 25 % · Detections below this score…   │  share hint + help under the field
│                         Reset to default│  only when the value differs from the default
│ ▸ Advanced (2)                          │  closed by default; count of fields; "2 changed" if any
└─────────────────────────────────────────┘
```

- **Header**: the name field (text, `maxLength` 80, commits like any text field, undo label "Rename
  {block}"), then block name · category · `v1` badge (§5), the block's one-line help
  (`workflowEditor.blocks.<type>.help`, already in the locales) and **Learn more** (opens the block's
  docs page in a new tab; hidden until the docs pages exist). ✕ closes the inspector (Esc does too
  when focus is in the inspector header, not in a field).
- **Params tab** scrolls on its own; the header and tab list stay put.
- **Field**: label above the input (360 px is too narrow for side-by-side labels in pt), input full
  width with the unit inside the box on the right, help under it in `--text-2` (always visible, never
  only a tooltip), the error under the help, then **Reset to default**. Vertical rhythm `--space-4`
  between fields. Paired bounds (min / max width, height, area) sit side by side in one `fieldset`
  with a legend ("Width") and two inputs labelled "Minimum" and "Maximum"; at an inspector width
  below 320 px they stack.
- **Blocks with no params** (Input): the tab says "This block has no settings." with the block help,
  no empty form.
- **Dependent fields**: a field that only acts when another is on (Stitch `cut_overlap` and
  `cut_score_ratio` need `drop_cut_boxes`) stays visible but `readonly` with the note "Used only when
  {other} is on." (pattern from Unreal's edit conditions; hiding would make the form jump).
- **Context hints**, not errors: Stitch `drop_cut_boxes` on with no `tiles` input connected shows the
  note "Needs the tiles input connected to work." (with a **Show port** link that opens the Ports tab
  on `tiles`).

#### 6.1.3 Defaults, optional fields and Reset to default

- The document stores **only the params the user changed**; a param absent from `node.params` uses
  the schema default, which the field shows as its value (not as a placeholder). New blocks start
  with `params: {}` (already so in `graphEdit.addNode`). See D2.
- A field whose stored value differs from the default shows a small link-style button
  **Reset to default** under it and a 6 px dot before the label (`--accent`, plus the hidden text
  "changed" for screen readers). Reset removes the key from `node.params`; it is one undo step
  "Reset {param} on {block}". Focus stays on the field after reset.
- The **Advanced** disclosure summary says "Advanced (3)" and, when any of them differs from its
  default, "Advanced (3 · 1 changed)", so a changed hidden value is never invisible. The disclosure
  opens by itself when "Show me" or a client error targets a field inside it.
- A block-level menu (⋯ in the Params tab, right of the tab list) has **Reset all to default**,
  enabled only when something changed; one undo step "Reset all params on {block}". No confirmation
  (undo is one key away, toast with Undo as in §4.4).
- Optional numbers (`anyOf … null`, e.g. Score and size filter `max_width`): empty means "no limit",
  stored as `null` only if the default is not `null`; since the defaults are `null`, clearing the field
  simply removes the key. Help ends with "Leave empty for no limit."
- A value equal to the default is never stored: typing the default back removes the key (so "Reset
  to default" disappears and the content hash matches an untouched block).

#### 6.1.4 When edits apply, and undo

There is **no Apply or Done button**: the inspector edits the draft directly, like Roboflow's block
panel and unlike Node-RED's edit tray with Done/Cancel (a modal step would hide the canvas and the
issues while editing). Every change is safe because the draft is local, undo exists and Save is the
only step that makes a version.

| Widget | Commit (writes the document, one undo step, starts live validation §3.6) |
|---|---|
| Checkbox, radio, select, class-list checkbox, model slot | on change |
| Text and number inputs | on blur, on Enter, and on ▲▼ / ↑↓ (each key press while the field keeps focus is coalesced into the same step until blur) |
| Name field | on blur or Enter |
| Reset to default / Reset all | on click |

- **Esc** in a text or number field with uncommitted typing puts back the committed value and keeps
  focus; a second Esc moves focus to the block on the canvas (the §8.2 Esc chain).
- **One step per field commit**, labelled "Change {param} on {block}" (pt "Alterar {param} em
  {block}"), {param} being the translated label. A commit whose value equals the current one adds no
  step. This refines §4.5 ("coalesced until the field loses focus").
- **Undo / redo of a param step** selects that block, opens the inspector on Params (and the Advanced
  disclosure if needed), scrolls the field into view and flashes its background with `--bg-selected`
  for 600 ms (no flash under reduced motion); focus does not move unless it was already in the
  inspector, in which case it goes to that field. Announcement: "Undone: change Minimum score on
  Detect vehicles."
- **Ctrl/⌘+Z inside a text field** with uncommitted typing is the browser's own text undo. When the
  field holds the committed value, Ctrl/⌘+Z goes to the editor history.
- **Switching selection** with uncommitted typing commits it first (blur happens anyway). If the typed
  text cannot be read as a number (§6.1.7), it is not committed, the field's value goes back to the
  committed one, and the polite live region says "{param} was not changed: {reason}."
- The params commit marks the document as changed: "● Unsaved changes", local draft write (§3.5),
  Test results "Out of date" (§3.10).

#### 6.1.5 Detect: the model slot (shared with #103 part 4)

`detect.model_id` (string ≤ 64, default `""`) is not a text field. It gets a **model slot** at the top
of the Params tab, labelled "Model". The full picker (search, versions, foundation vs trained vs
imported groups, class mapping preview) is **#103 part 4** and has its own spec,
[model-picker.md](model-picker.md); 63b ships the slot,
its states and a minimal chooser so a Detect workflow can be built and saved (issue #63 done-when).

| State | What the slot shows |
|---|---|
| Loading models (`GET /api/v1/models`, first page, `limit` 100, sorted by name) | one skeleton line the height of a select |
| No model imported | an inline empty state inside the slot (not a page-size one): icon, "No model yet. Import an ONNX detection model to use this block." and the link **Open Models** (`/p/:pid/models`, same tab; the draft is kept, §3.5). The field is described by the `workflow_block_rule` "choose a model" message only after the first live validation, never on first open |
| Models exist, none chosen | native `select` with a first option "Choose a model…" (value `""`) and one option per model "{name} · {size}"; the empty choice is a client error after validation ("Choose a model.") |
| Model chosen | the select shows it; under it, one line "{n} classes · imported {date}" and **Open in Models** |
| Chosen model no longer exists | the select shows "Missing model ({id})" as a disabled current option, error "This model is no longer in Models. Choose another." |
| Models could not be loaded | "Could not load the models." **Try again** (the current `model_id` stays and is shown as its id) |
| Read-only / draft lock | the chosen model's name as read-only text with **Open in Models** |

Changing the model is one undo step "Change Model on {block}". 63b does **not** change the class set
when the model changes; filling it from the model's class names is specified in
[model-picker.md §5.2](model-picker.md#52-what-happens-to-the-class-set-when-the-model-changes).

#### 6.1.6 Class lists (class set, Detect classes, Class filter, Condition)

Three different things look alike; the form keeps them apart by label and help.

**a. "Classes of this block"** — `node.class_set`, model slots only (`class_slot: true`, i.e. Detect).
It is an ordered list: the model's class `i` becomes `class_set[i]` (detect.py), so order matters.
Read-only in 63b; editing (D7) is replaced by the mapping table of
[model-picker.md §5.3](model-picker.md#53-the-mapping-table), which supersedes the list below.

- Rows: position number, class name with its colour swatch, **Move up** / **Move down** icon buttons
  (keyboard reordering, no drag-only), **Remove**. Drag handles may be added for pointers.
- **Add class** opens a combobox over the project's active classes (`GET /api/v1/projects/{id}/classes`)
  not already in the list; typing a new name offers "Create class “{name}”", which writes the project
  catalog through `PUT …/classes` only after a confirm step in the popover ("Add “{name}” to the
  project's classes?" Cancel · **Add class**), as the first draft said.
- Help: "The order must match the model's classes: the model's first class becomes the first one
  here." Empty list: inline note "No classes yet. Add the classes this model finds." and the
  `workflow_empty_class_set` error after validation.
- Changes are one undo step each ("Add class {name} to {block}", "Move class {name} in {block}",
  "Remove class {name} from {block}").

**b. Detect `classes`** — which of the block's own classes it keeps (empty = all).

- Radio group "Classes to keep": **All classes of this block** (stores `[]`, the default) · **Only
  these**, which reveals a checkbox list of the class set. Choosing "Only these" with nothing ticked
  keeps the radio and shows "Tick at least one class, or choose All." (not committed until one class
  is ticked, so the stored value never means the opposite of what the screen says).
- A ticked class later removed from the class set stays listed, ticked, struck through, with the
  error "Not in this block's classes any more." and a **Remove** button.

**c. Class filter and Condition `classes`** — classes that reach the block from upstream.

- A checkbox list. **Options** = classes that can reach this block: the union of the class sets of
  the model slots upstream (walk the edges backwards; filters only narrow, the server's
  `workflow_class_not_in_upstream` stays authoritative). Ordered as in the project catalog.
- Project classes that cannot reach the block are behind a toggle "Show the others ({count})", listed
  disabled with the reason "Not found by the blocks before this one" (the same learning pattern as the
  connect list §4.2).
- No upstream model slot yet: the list is replaced by the note "Connect a block that finds classes
  first, such as Detect." with **Show port** (Ports tab, `detections`).
- Class filter puts **mode** first (radio "What to do": **Keep only these** · **Drop these**), then
  the list, so the sentence reads top-down. Condition puts the list first, then Minimum count and
  Minimum score.
- Empty selection: client error "Choose at least one class." after the first validation of this
  block (the block-rule `choose at least one class`).
- More than 8 options: a filter text box above the list and **Select all** / **Clear** buttons (each
  one undo step). Lists show at most 10 rows, then scroll inside the field (`max-height`, keyboard
  scrolls with the focus).
- Ticking or unticking is one undo step ("Change Classes on {block}").

#### 6.1.7 Validation and messages

Two layers, the same as §3.6:

1. **Client field rules** run on every keystroke for *parse* errors and on commit for *rule* errors,
   from the schema plus the block rules known to the frontend (table below). Messages appear under
   the field at once after a commit (not while the user is still typing a first value), with
   `aria-invalid="true"` and the message linked by `aria-describedby` (as `FormField` does).
2. **Server issues** (`POST …/validate`) are authoritative. A server issue for this node is shown
   under the field the client rule table maps it to (by `code` and the engine message pattern) and
   otherwise in the block issue list at the top of the Params tab, each with **Show me** where it
   points to a port or edge. The same problem is never shown twice: when a client message on a field
   covers a server issue, the server one is hidden. See D3 about a structured param path.

What is committed:

- A value that **parses** but breaks a bound (e.g. `1,5` for a score) **is committed** and reported:
  the draft keeps what the user typed, the node and the toolbar count it as an issue, Save is refused
  (§3.7, Q2). Typing never blocks.
- Text that **does not parse** (letters, two separators, empty in a non-optional number, a decimal in
  an integer field) is **not committed**: the field keeps the text with the error, the document keeps
  the last good value, and leaving the field puts the good value back (§6.1.4).

| Rule (source) | en | pt |
|---|---|---|
| not a number | Enter a number. | Digite um número. |
| integer expected | Enter a whole number. | Digite um número inteiro. |
| empty, not optional | Enter a value. The default is {default}. | Digite um valor. O padrão é {default}. |
| `minimum` / `maximum` | Enter a number from {min} to {max}. | Digite um número de {min} a {max}. |
| only `minimum` | Enter {min} or more. | Digite {min} ou mais. |
| `exclusiveMaximum` (Slice overlap) | Enter a number from {min} up to, but not including, {max}. | Digite um número de {min} até {max}, sem incluir {max}. |
| `exclusiveMinimum` (Stitch cut overlap) | Enter a number above {min} and up to {max}. | Digite um número acima de {min} e até {max}. |
| `maxLength` | Use at most {max} characters. | Use no máximo {max} caracteres. |
| min above max (Score and size filter) | The minimum is above the maximum. | O mínimo está acima do máximo. |
| empty class list (Class filter, Condition) | Choose at least one class. | Escolha pelo menos uma classe. |
| no model (Detect) | Choose a model. | Escolha um modelo. |
| missing model (Detect) | This model is no longer in Models. Choose another. | Este modelo não está mais em Modelos. Escolha outro. |
| class not in the block's classes (Detect) | Not in this block's classes any more. | Não está mais nas classes deste bloco. |
| class not upstream (server `workflow_class_not_in_upstream`) | The blocks before this one never find {class}. | Os blocos antes deste nunca encontram {class}. |
| empty class set (server `workflow_empty_class_set`) | Add at least one class to this block. | Adicione pelo menos uma classe a este bloco. |
| unparsable value not committed (live region) | {param} was not changed: {reason} | {param} não foi alterado: {reason} |

For a min-above-max pair the message sits under the pair's fieldset and both inputs get
`aria-invalid`. Messages never use the parameter's code name (`min_width`), only its label.

#### 6.1.8 Read-only and the draft lock

- **Read-only** (§3.4: archived project, older version, phone, unknown block): every field is shown
  as its value in a `readonly` input (still focusable and readable, `--text` colour, `--bg-surface-2`
  background, no ▲▼ buttons); checkboxes and radios are `aria-readonly`, still show their state and do
  not toggle; class lists show the chosen classes as a plain list; Reset links, the ⋯ menu,
  Add class and Move buttons are hidden; the model slot shows the model name. Advanced still opens.
  Any edit attempt (typing, Space on a checkbox) announces "This workflow is read-only." once per
  session (the existing `readOnly.announce`).
- **Draft lock** (from the local draft piece of #63c, §3.5): while the restore banner is up
  ("You have unsaved changes from 10:42… Restore · Discard"), edits are refused so the user cannot
  build on a document that Restore would then overwrite. The inspector looks exactly as read-only,
  plus a one-line note at the top of the Params tab: "Restore or discard your unsaved changes before
  editing." with the button **Go to the banner** (moves focus to the banner's Restore button). An edit
  attempt announces the same sentence once. After Restore or Discard the lock lifts at once and focus
  stays where it was.
- Server disconnected is **not** read-only for the inspector: edits go to the local draft (§3.4).

#### 6.1.9 Empty and multi-selection states

| Selection | Inspector shows |
|---|---|
| Nothing | Workflow summary (blocks, model blocks, version and its note) and "Select a block to change it." (existing `inspector.nothing`). On tablet the drawer closes instead. |
| One block | §6.1.2 |
| Several blocks | "{count} blocks selected", the list of their names (each a button that selects only that block), **Tidy up selection** and **Delete** (§4.3). **No shared editing of params** in v1 (D4). |
| One connection (edge) | "Connection" with "{source block} › {port} → {target block} › {port}", the kind, the adapter chip if any (§4.2), **Disconnect** |
| Unknown block (`workflow_unknown_block`) | header "Unknown block: name@version", the raw params as a read-only list (key: value), and "Remove this block to edit the workflow." |
| Catalog failed to load | "Block settings could not be loaded." **Try again** (refetches `GET /api/v1/blocks`) |

#### 6.1.10 Keyboard, screen reader and layout

- **Enter on a block** (canvas or list view) opens the inspector and focuses the first field of
  Params (the name field is skipped: renaming is rarer than tuning). **F6** reaches the inspector as a
  region (§8.1). Tab order inside: ✕ → name → tabs → Params ⋯ menu → fields in visual order (inside
  Advanced only when open) → Reset links follow their field.
- Tab list: arrow keys between Params, Output, Ports (Tabs component). Radio groups: arrow keys move
  and commit (native). Checkbox lists: Tab through boxes, Space toggles.
- **Esc chain**: Esc in a field with uncommitted text reverts it; next Esc → focus back to the block on
  the canvas; inside a popover (Add class) Esc closes it and returns to its button.
- **Screen reader**: the `<aside>` is labelled "Block settings: {block title}". Each field's
  accessible description is help + share hint + error, in that order; units are in the label's
  accessible name ("Tile size, pixels"), not read from the suffix glyph. Bounds go in the
  description only after an error. The changed dot reads "changed". Commits are silent (the value is
  already read back); undo/redo, Reset all, lock refusals and not-committed values go to the editor's
  polite live region. The block issue list is a `list` with a heading "{count} problems in this block".
- **Layout**:
  - **1280 px (desktop)**: right column `--inspector-w` 360 px, full height between toolbar and bottom
    panel; collapsible with ✕ / the toolbar's inspector toggle; opens by itself on keyboard select and
    Show me (§2.1).
  - **768 px (tablet)**: the inspector is the right drawer (Dialog variant "drawer",
    `min(--drawer-w, 90vw)`, §2.2), opened by selecting a block, closed with ✕, Esc on the drawer, or
    a tap on empty canvas; closing it keeps the selection. While open, focus stays in it (Dialog
    rules). All touch
    targets 44 px (`--touch`): ▲▼ buttons, checkboxes (hit area), Move up/down, Reset links (padding).
  - **375 px (phone)**: no inspector. The read-only list view (§2.3) expands each row to a definition
    list of its params: label, value with unit ("Minimum score: 0,25 (25 %)"), "default" after
    unchanged values, and only the changed Advanced ones (plus "and {n} more at default").
- **Light and dark**: tokens only (§9). Inputs use the existing `.input` styles; the changed dot
  `--accent`; errors `--danger` text with the icon (as `FormField`); read-only fields `--bg-surface-2`;
  the draft-lock note uses the `info` tone of banners. High contrast: the changed dot gets a 1 px
  `--text` outline. Nothing new needs a token except, if wanted, `--inspector-field-gap` (use
  `--space-4` first).

#### 6.1.11 Field table of the built-in blocks

Order is the order in the form. *Share* = the value is 0–1 and a "= {percent} %" hint is shown. Step is
for ▲▼ and ↑↓ only; any precision can be typed. "Adv." = under Advanced. Bounds and defaults are the
schema's (do not copy them into code). pt keeps English technical terms (IoU, NMS, SAHI, score, crop)
and says "bloco".

| Block · param | Widget, unit, step | Adv. | en label — help | pt label — help |
|---|---|---|---|---|
| Input | none | | This block has no settings. | Este bloco não tem configurações. |
| Detect · `model_id` | model slot §6.1.5 | | Model — The ONNX detection model this block runs. | Modelo — O modelo de detecção ONNX que este bloco roda. |
| Detect · class set | class set §6.1.6a | | Classes of this block — The order must match the model's classes: the model's first class becomes the first one here. | Classes deste bloco — A ordem precisa seguir a do modelo: a primeira classe do modelo vira a primeira daqui. |
| Detect · `classes` | §6.1.6b | | Classes to keep — Keep every class of this block, or only some. | Classes a manter — Mantenha todas as classes deste bloco ou só algumas. |
| Detect · `score_threshold` | number, share, step 0.05 | | Minimum score — Detections below this score are dropped. Lower finds more objects but more mistakes. | Score mínimo — Detecções abaixo deste score são descartadas. Mais baixo acha mais objetos, mas erra mais. |
| Detect · `iou_threshold` | number, share, step 0.05 | ✓ | Overlap to merge (IoU) — Boxes of one class that overlap more than this are merged into the best one. | Sobreposição para juntar (IoU) — Caixas da mesma classe que se sobrepõem mais que isto viram uma só, a melhor. |
| Detect · `max_detections` | integer, step 10 | ✓ | Most detections per image — Keeps only the best ones in each image or tile. | Máximo de detecções por imagem — Mantém só as melhores em cada imagem ou parte. |
| Slice · `tile_size` | integer, px, step 32 | | Tile size — Side of each square tile. Smaller tiles find small objects but take longer. | Tamanho da parte — Lado de cada parte quadrada. Partes menores acham objetos pequenos, mas demoram mais. |
| Slice · `overlap_ratio` | number, share, step 0.05 | | Overlap — How much of a tile the next one covers again, so objects on a border are not cut. | Sobreposição — Quanto de cada parte a seguinte cobre de novo, para não cortar objetos na borda. |
| Slice · `include_full_image` | checkbox | ✓ | Also use the whole image — Adds the full image as one more tile, to find large objects too. | Usar também a imagem inteira — Adiciona a imagem inteira como mais uma parte, para achar objetos grandes. |
| Stitch · `iou_threshold` | number, share, step 0.05 | | Overlap limit (IoU) — Boxes overlapping a kept box more than this are removed. Lower removes more. | Limite de sobreposição (IoU) — Caixas que cobrem uma caixa mantida mais que isto são removidas. Mais baixo remove mais. |
| Stitch · `class_agnostic` | checkbox | | Compare across classes — Also remove overlapping boxes of different classes. | Comparar entre classes — Remove também caixas sobrepostas de classes diferentes. |
| Stitch · `drop_cut_boxes` | checkbox | | Drop boxes cut by a tile border — Keeps the fuller box instead. Needs the tiles input. | Descartar caixas cortadas na borda — Mantém a caixa mais completa. Precisa da entrada tiles. |
| Stitch · `cut_overlap` | number, share, step 0.05; depends on `drop_cut_boxes` | ✓ | Cover needed to replace — How much of a cut box a larger box must cover to replace it. | Cobertura para substituir — Quanto da caixa cortada uma caixa maior precisa cobrir para substituí-la. |
| Stitch · `cut_score_ratio` | number, share, step 0.05; depends on `drop_cut_boxes` | ✓ | Score needed to replace — The larger box needs at least this share of the cut box's score. 1 means as confident. | Score para substituir — A caixa maior precisa de pelo menos esta parte do score da cortada. 1 é o mesmo score. |
| NMS · `iou_threshold` | number, share, step 0.05 | | Overlap limit (IoU) — (as Stitch) | Limite de sobreposição (IoU) — (como em Juntar) |
| NMS · `class_agnostic` | checkbox | | Compare across classes — (as Stitch) | Comparar entre classes — (como em Juntar) |
| Class filter · `mode` | radio: keep · drop | | What to do — Keep only these · Drop these | O que fazer — Manter só estas · Descartar estas |
| Class filter · `classes` | §6.1.6c | | Classes — The classes this block keeps or drops. | Classes — As classes que este bloco mantém ou descarta. |
| Score and size filter · `min_score` | number, share, step 0.05 | | Minimum score — Detections below this score are dropped. | Score mínimo — Detecções abaixo deste score são descartadas. |
| Score and size filter · `min_width` / `max_width` | pair, px, step 1; max optional | | Width — Minimum · Maximum. Leave the maximum empty for no limit. | Largura — Mínimo · Máximo. Deixe o máximo vazio para não ter limite. |
| Score and size filter · `min_height` / `max_height` | pair, px, step 1; max optional | | Height — (as Width) | Altura — (como Largura) |
| Score and size filter · `min_area` / `max_area` | pair, px², step 100; max optional | ✓ | Area — (as Width) | Área — (como Largura) |
| Score and size filter · `measure_in` | radio: original · box | ✓ | Measure in — Pixels of the original image · The box's own frame (tile or crop) | Medir em — Pixels da imagem original · O próprio quadro da caixa (parte ou crop) |
| Score and size filter · `drop_empty` | checkbox | ✓ | Drop empty boxes — Removes boxes with no width or height. | Descartar caixas vazias — Remove caixas sem largura ou altura. |
| Crop · `pad_ratio` | number, share (of the box), step 0.05 | | Padding — Space added on each side, as a share of the box. 0.1 adds 10 %. | Margem — Espaço somado em cada lado, como parte da caixa. 0,1 soma 10 %. |
| Crop · `pad_pixels` | number, px, step 1 | ✓ | Extra padding — Pixels added on each side, on top of the padding. | Margem extra — Pixels somados em cada lado, além da margem. |
| Crop · `square` | checkbox | | Make square — Uses the longer side for both, centred on the box. | Deixar quadrado — Usa o lado maior nos dois sentidos, centrado na caixa. |
| Attach labels · `top_k` | integer, step 1 | | Classes per region — How many of the best classes of each crop are added to its detection. | Classes por região — Quantas das melhores classes de cada crop vão para a detecção. |
| Attach labels · `min_score` | number, share, step 0.05 | | Minimum score — Classes below this score are not added. | Score mínimo — Classes abaixo deste score não são adicionadas. |
| Condition · `classes` | §6.1.6c | | Classes — A detection of any of these counts. | Classes — Uma detecção de qualquer uma destas conta. |
| Condition · `min_count` | integer, step 1 | | Minimum count — How many matching detections let the next blocks run. 1 means at least one. | Quantidade mínima — Quantas detecções iguais deixam os próximos blocos rodarem. 1 é pelo menos uma. |
| Condition · `min_score` | number, share, step 0.05 | | Minimum score — Detections below this score do not count. | Score mínimo — Detecções abaixo deste score não contam. |
| Output · `include_masks` | checkbox | | Include masks — Adds each region's mask to the report. Turn off for smaller reports. | Incluir máscaras — Adiciona a máscara de cada região ao relatório. Desligue para relatórios menores. |

Share hint: "= {percent} %" (pt "= {percent} %"), locale-formatted, whole percent unless the value has
more precision ("= 12,5 %"). For Crop padding: "= {percent} % of the box" (pt "= {percent} % da
caixa").

#### 6.1.12 Decisions (63b)

Working decisions taken during coordination on 2026-12-25, open to review by the project lead: D1–D6 as
proposed. D7 moves out of 63b: in 63b the Detect class set is shown read-only (the model's class names), and
editing it (ordered list, Add / Move / Remove, create class after confirm) ships with #103 part 4, together with
filling it from the model. D3's backend change is its own small backend PR before 63b's coding starts.

- **D1 Hints in the frontend.** Labels, help, units, steps and Advanced live in `paramHints.ts` (and the
  locales), not in the backend schema; the schema keeps types, bounds and defaults. Alternative: add
  `json_schema_extra` (`x-unit`, `x-advanced`, i18n keys) to each params model, which plugins could
  then use too. Proposal: frontend now, revisit when plugin blocks arrive.
- **D2 Sparse params.** Only changed params are stored; defaults come from the block version. Keeps
  documents small and the hash of an untouched block stable.
- **D3 Server issue → field.** The engine's issues carry no param path (only `port`), and block rules
  are English text. Proposal: a small backend change in #63c or a follow-up adds `params.param` (and a
  stable `params.rule`) to `IssueResponse` for `workflow_invalid_params` and block rules; until then
  the client rules of §6.1.7 place known problems on their field and anything else goes to the block
  issue list.
- **D4 No multi-block editing** of params in v1 (Unreal and n8n-style shared editing is rarely needed
  with ≤ 15 blocks and needs "mixed value" states).
- **D5 Minimal model chooser in 63b**: a plain select of imported models so a Detect workflow can be
  saved now; #103 part 4 replaces it with the full picker inside the same slot.
- **D6 Numbers as 0–1 with a percent hint**, no sliders by default (precise typing, works with
  screen readers and pt decimals); a slider can be added per hint later.
- **D7 Class set editing in 63b** (ordered list, Add / Move / Remove, create class after confirm). It
  could move to #103 part 4 together with filling it from the model. Moved: see [model-picker.md](model-picker.md).

#### 6.1.13 Sources

Patterns were taken from the public documentation and common use of node editors, adapted rather than
copied: Roboflow Workflows' block panel (live edits, model chosen per block, class filter from the
model's classes; [build guide](https://docs.roboflow.com/workflows/build/build-a-workflow)); Node-RED's
edit dialog (properties vs description, an error marker on nodes with invalid settings — we drop its
Done/Cancel step; [nodes](https://nodered.org/docs/user-guide/editor/workspace/nodes)); Unreal Engine's
Details panel (reset-to-default per property, an advanced section, edit conditions that disable rather
than hide); n8n's node view (parameters apart from node settings, notes on the node;
[nodes](https://docs.n8n.io/workflows/components/nodes/)).

### 6.2 Help text style

Plain words, second person, ≤ 140 characters, says the effect and the trade-off: "Bigger tiles are
faster but miss small objects." Never only the parameter name repeated.

### 6.3 Test-on-a-sample strip and output view

The **Test on a sample** tab of the bottom panel:

```
│ [thumb] street_041.jpg  (Task: March import)  Change image │ ✓ Finished in 2.4 s  [ Run again ] │
│ Image ✓ 3 ms · Slice ✓ 20 ms · Detect ✓ 1.2 s · Stitch ✓ 9 ms · Crop ✓ · Classify ↺ cached · … │
```

- **Pick an image** opens a dialog with the items of the project (reuse `data/ItemsGrid.tsx` with
  `CursorPager`, single selection, the Items filters); Cancel · **Use this image**. The last item used
  is remembered per project. With no items: "Import images first" → Import.
- The second line is a horizontal, keyboard-navigable list of blocks in run order with status and
  time; clicking one selects the node.
- **Output** tab of the inspector for the selected block after a test: the output drawn on the full
  image (boxes/masks/labels through the transform chain), counts ("14 detections: 9 vehicle, 5
  person"), timing, and for tiles/crops a small paged grid of the sub-images. Skipped and failed
  blocks explain why here. Copy details copies the code and the trace of this block.
- The `/p/:pid/workflow/test` tab opens this same editor with `panel=test` (one place to test; see
  Q5).

## 7. Copy (en / pt)

pt keeps English technical terms untranslated ("block" is "bloco" in pt, see §13; the pt column below already says "bloco"): workflow, NMS, SAHI, crop, embedding, score,
port kind names. Keys live under
`workflowEditor.*` in `frontend/src/i18n/locales/{en,pt}.json`. Placeholders use ICU.

### 7.1 Toolbar, regions and actions

| Key | en | pt |
|---|---|---|
| `toolbar.version` | Version {number} | Versão {number} |
| `toolbar.versionLatest` | Version {number} (latest) | Versão {number} (mais recente) |
| `toolbar.draft` | Draft (not saved) | Rascunho (não salvo) |
| `toolbar.draftNoVersion` | Draft (not saved) · no version yet | Rascunho (não salvo) · ainda sem versão |
| `toolbar.unsaved` | Unsaved changes | Alterações não salvas |
| `toolbar.saved` | Saved | Salvo |
| `toolbar.draftKept` | Draft kept on this device at {time} | Rascunho guardado neste dispositivo às {time} |
| `toolbar.checking` | Checking… | Verificando… |
| `toolbar.noIssues` | No issues | Nenhum problema |
| `toolbar.issues` | {count, plural, one {# issue} other {# issues}} | {count, plural, one {# problema} other {# problemas}} |
| `toolbar.checkFailed` | Could not check the workflow. | Não foi possível verificar o workflow. |
| `toolbar.undo` | Undo: {action} | Desfazer: {action} |
| `toolbar.redo` | Redo: {action} | Refazer: {action} |
| `toolbar.tidy` | Tidy up | Organizar |
| `toolbar.fit` | Fit to screen | Ajustar à tela |
| `toolbar.zoom` | Zoom {percent} | Zoom {percent} |
| `toolbar.listView` | List view | Ver como lista |
| `toolbar.canvasView` | Canvas view | Ver como diagrama |
| `toolbar.more` | More actions | Mais ações |
| `toolbar.save` | Save version | Salvar versão |
| `toolbar.saveNoChanges` | No changes to save | Não há alterações para salvar |
| `toolbar.saveKeys` | Save a new version (Ctrl/⌘+S) | Salvar uma nova versão (Ctrl/⌘+S) |
| `regions.palette` | Blocks | Blocos |
| `regions.canvas` | Workflow canvas | Diagrama do workflow |
| `regions.inspector` | Block settings | Configurações do bloco |
| `regions.bottom` | Issues and test | Problemas e teste |
| `palette.search` | Search blocks | Buscar blocos |
| `palette.addBlock` | Add block | Adicionar bloco |
| `palette.addAfter` | Add after {block} | Adicionar depois de {block} |
| `palette.needsGpu` | Needs GPU | Precisa de GPU |
| `palette.limitChip` | Limit reached | Limite atingido |
| `palette.noResults` | No block matches “{query}”. | Nenhum bloco corresponde a “{query}”. |
| `categories.input` / `preprocess` / `models` / `logic` / `regions` / `output` | Input · Pre-process · Models · Logic · Regions · Output | Entrada · Pré-processamento · Modelos · Lógica · Regiões · Saída |

### 7.2 States, banners and dialogs

| Key | en | pt |
|---|---|---|
| `empty.message` | This project has no workflow yet. Start from a template or build one block by block. | Este projeto ainda não tem workflow. Comece por um modelo ou monte um bloco de cada vez. |
| `empty.template` | Start from a template | Começar por um modelo |
| `empty.blank` | Start with a blank canvas | Começar do zero |
| `empty.templateAdded` | Template added. Check the blocks, then save the first version. | Modelo adicionado. Confira os blocos e salve a primeira versão. |
| `templateDialog.title` | Start from a template | Começar por um modelo |
| `templateDialog.use` | Use template | Usar modelo |
| `loading` | Loading the workflow… | Carregando o workflow… |
| `loadingSlow` | This is taking longer than usual. | Está demorando mais que o normal. |
| `loadError` | The workflow could not be loaded. | Não foi possível carregar o workflow. |
| `retry` | Try again | Tentar de novo |
| `readOnly.archived` | This project is archived. Unarchive it to edit the workflow. | Este projeto está arquivado. Desarquive-o para editar o workflow. |
| `readOnly.openSettings` | Open project settings | Abrir configurações do projeto |
| `readOnly.older` | You are looking at version {number}. Version {latest} is the latest. | Você está vendo a versão {number}. A versão {latest} é a mais recente. |
| `readOnly.editFrom` | Edit from this version | Editar a partir desta versão |
| `readOnly.openLatest` | Open latest | Abrir a mais recente |
| `readOnly.phone` | Open on a larger screen to edit this workflow. | Abra em uma tela maior para editar este workflow. |
| `readOnly.announce` | This workflow is read-only. | Este workflow é somente leitura. |
| `draft.restorePrompt` | You have unsaved changes from {time} (based on version {number}). | Há alterações não salvas, guardadas às {time} (baseadas na versão {number}). |
| `draft.restorePromptDay` (another day: {time} has the date) | You have unsaved changes from {time} (based on version {number}). | Há alterações não salvas, guardadas em {time} (baseadas na versão {number}). |
| `draft.restorePromptNoBase` | You have unsaved changes from {time} (no version saved yet). | Há alterações não salvas, guardadas às {time} (ainda sem versão). |
| `draft.restorePromptNoBaseDay` | You have unsaved changes from {time} (no version saved yet). | Há alterações não salvas, guardadas em {time} (ainda sem versão). |
| `draft.newerSaved` | Version {latest} was saved since. | A versão {latest} foi salva depois disso. |
| `draft.restore` | Restore | Restaurar |
| `draft.discard` | Discard | Descartar |
| `draft.restored` | Restored the unsaved changes. | Alterações não salvas restauradas. |
| `draft.answerFirst` | Restore or discard the unsaved changes first. | Restaure ou descarte as alterações não salvas primeiro. |
| `leave.title` | Leave the editor? | Sair do editor? |
| `leave.body` | Your changes are kept on this device and you can restore them later. | Suas alterações ficam guardadas neste dispositivo e você pode restaurá-las depois. |
| `leave.confirm` | Leave | Sair |
| `save.title` | Save version {number} | Salvar versão {number} |
| `save.body` | A saved version never changes. Labels and models stay tied to the version they were made on. | Uma versão salva nunca muda. Rótulos e modelos ficam ligados à versão em que foram feitos. |
| `save.note` | Note (optional) | Nota (opcional) |
| `save.noteCount` | {count}/{max} | {count}/{max} |
| `save.saving` | Saving… | Salvando… |
| `save.done` | Version {number} saved. | Versão {number} salva. |
| `save.unchanged` | No changes since version {number}. Nothing was saved. | Nenhuma alteração desde a versão {number}. Nada foi salvo. |
| `save.fixFirst` | {count, plural, one {Fix # issue before saving.} other {Fix # issues before saving.}} | {count, plural, one {Corrija # problema antes de salvar.} other {Corrija # problemas antes de salvar.}} |
| `save.failed` | The version could not be saved. Your changes are still here. | Não foi possível salvar a versão. Suas alterações continuam aqui. |
| `conflict.title` | Version {latest} was saved while you were editing | A versão {latest} foi salva enquanto você editava |
| `conflict.body` | Your changes are still here. Saving now makes version {next} from your draft, and version {latest} stays in the history. | Suas alterações continuam aqui. Salvar agora cria a versão {next} a partir do seu rascunho, e a versão {latest} continua no histórico. |
| `conflict.openLatest` | Open version {latest} in a new tab | Abrir a versão {latest} em outra aba |
| `conflict.saveAnyway` | Save as version {next} | Salvar como versão {next} |
| `deleted` | {count, plural, one {Deleted # block.} other {Deleted # blocks.}} | {count, plural, one {# bloco excluído.} other {# blocos excluídos.}} |
| `undo` | Undo | Desfazer |

### 7.3 Canvas, ports and connect list

| Key | en | pt |
|---|---|---|
| `node.optional` | optional | opcional |
| `node.newerVersion` | Version {version} of this block exists | Existe a versão {version} deste bloco |
| `node.unknownBlock` | Unknown block: {ref} | Bloco desconhecido: {ref} |
| `node.classes` | classes: {list} | classes: {list} |
| `port.required` | Required. | Obrigatória. |
| `connect.title` | Connect {port} ({block}) to… | Conectar {port} ({block}) a… |
| `connect.replaces` | replaces {source} | substitui {source} |
| `connect.showOthers` | {count, plural, one {Show the other one (#)} other {Show the others (#)}} | {count, plural, one {Mostrar a outra (#)} other {Mostrar as outras (#)}} |
| `connect.incompatible` | {target} needs {expected}; this is {actual}. | {target} precisa de {expected}; esta é {actual}. |
| `connect.loop` | This would make a loop. | Isso criaria um ciclo. |
| `connect.adapter` | adapter: masks are dropped | adaptador: as máscaras são descartadas |
| `connect.done` | Connected {source} to {target}. | {source} conectada a {target}. |
| `connect.disconnect` | Disconnect | Desconectar |
| `select.many` | {count} blocks selected | {count} blocos selecionados |
| `inspector.nothing` | Select a block to change it. | Selecione um bloco para alterá-lo. |
| `inspector.params` / `output` / `ports` | Params · Output · Ports | Parâmetros · Saída · Portas |
| `inspector.advanced` | Advanced | Avançado |
| `inspector.reset` | Reset to default | Voltar ao padrão |
| `inspector.learnMore` | Learn more | Saiba mais |
| `inspector.noModel` | No model yet — open Models | Nenhum modelo ainda — abrir Modelos |
| `inspector.*` (params form) | see §7.6 | see §7.6 |
| `showMe` | Show me | Mostrar |

Port kind names stay in English in both languages (`image`, `detections`…), with a translated
description in the tooltip (en "boxes with class and score" / pt "caixas com classe e score").

### 7.4 Issue messages (by code)

`{block}` is the node title, `{port}` the port name, both inserted by the UI.

| Code | en | pt |
|---|---|---|
| `workflow_required_input_missing` | {block}: input “{port}” is not connected. | {block}: a entrada “{port}” não está conectada. |
| `workflow_kind_mismatch` | {block}: “{port}” gets the wrong kind of data. | {block}: “{port}” recebe um tipo de dado errado. |
| `workflow_input_already_connected` | {block}: “{port}” has more than one connection. | {block}: “{port}” tem mais de uma conexão. |
| `workflow_cycle` | These blocks form a loop; a workflow must flow one way. | Estes blocos formam um ciclo; o workflow precisa seguir em um só sentido. |
| `workflow_invalid_params` | {block}: a parameter is not valid. | {block}: um parâmetro não é válido. |
| `workflow_unknown_block` | {block}: this block is not installed. | {block}: este bloco não está instalado. |
| `workflow_unknown_port` | {block}: port “{port}” does not exist. | {block}: a porta “{port}” não existe. |
| `workflow_unknown_class` | {block}: uses a class that is not in the project. | {block}: usa uma classe que não está no projeto. |
| `workflow_empty_class_set` | {block}: choose at least one class. | {block}: escolha pelo menos uma classe. |
| `workflow_class_not_in_upstream` | {block}: filters a class the previous block never finds. | {block}: filtra uma classe que o bloco anterior nunca encontra. |
| `workflow_missing_model_version` | {block}: choose a model. | {block}: escolha um modelo. |
| `workflow_duplicate_connection` | {block}: “{port}” is connected twice to the same output. | {block}: “{port}” está conectada duas vezes à mesma saída. |
| `workflow_block_limit_exceeded` | {block}: this workflow has more of this block than it may hold. | {block}: este workflow tem mais blocos deste tipo do que o permitido. |
| `workflow_block_rule` | {block}: {detail} | {block}: {detail} |
| other / unknown | {block}: {message} ({code}) | {block}: {message} ({code}) |

### 7.5 Test on a sample

| Key | en | pt |
|---|---|---|
| `test.pick` | Pick an image to run the workflow on. | Escolha uma imagem para rodar o workflow. |
| `test.pickButton` | Pick an image | Escolher imagem |
| `test.change` | Change image | Trocar imagem |
| `test.use` | Use this image | Usar esta imagem |
| `test.noItems` | Import images first. | Importe imagens primeiro. |
| `test.run` | Run test | Rodar teste |
| `test.runAgain` | Run again | Rodar de novo |
| `test.queued` | Waiting in the {queue} ({ahead} ahead) | Aguardando na {queue} ({ahead} na frente) |
| `test.progress` | {done} of {total} blocks | {done} de {total} blocos |
| `test.finished` | Finished in {time} | Concluído em {time} |
| `test.stopped` | Stopped at {block}: {reason} | Parou em {block}: {reason} |
| `test.outOfDate` | The workflow changed since this test. | O workflow mudou desde este teste. |
| `test.cancelled` | Test cancelled. | Teste cancelado. |
| `test.copyDetails` | Copy details | Copiar detalhes |
| `status.waiting` / `running` / `ran` / `cached` / `skipped` / `failed` / `notRun` | Waiting · Running · Ran · Cached · Skipped · Failed · Not run | Aguardando · Rodando · Rodou · Em cache · Pulado · Falhou · Não rodou |
| `status.skippedBy` | by {gate} | por {gate} |
| `status.notRunAfter` | after {block} failed | depois que {block} falhou |

### 7.6 Inspector params form (63b)

Field labels and help of the built-in blocks are in §6.1.11 (keys
`workflowEditor.params.<type>.<param>.label` / `.help`, enum values `….options.<value>`); validation
messages in §6.1.7 (keys `workflowEditor.inspector.errors.*`). The rest:

| Key | en | pt |
|---|---|---|
| `inspector.name` | Name | Nome |
| `inspector.close` | Close block settings | Fechar configurações do bloco |
| `inspector.region` | Block settings: {block} | Configurações do bloco: {block} |
| `inspector.noParams` | This block has no settings. | Este bloco não tem configurações. |
| `inspector.changed` | changed | alterado |
| `inspector.advancedCount` | {count, plural, one {Advanced (#)} other {Advanced (#)}} | {count, plural, one {Avançado (#)} other {Avançado (#)}} |
| `inspector.advancedChanged` | Advanced ({count} · {changed} changed) | Avançado ({count} · {changed} alterados) |
| `inspector.more` | More block actions | Mais ações do bloco |
| `inspector.resetAll` | Reset all to default | Voltar tudo ao padrão |
| `inspector.increase` / `decrease` | Increase {label} · Decrease {label} | Aumentar {label} · Diminuir {label} |
| `inspector.noLimit` | No limit | Sem limite |
| `inspector.share` | = {percent} % | = {percent} % |
| `inspector.shareOfBox` | = {percent} % of the box | = {percent} % da caixa |
| `inspector.minimum` / `maximum` | Minimum · Maximum | Mínimo · Máximo |
| `inspector.dependsOn` | Used only when {other} is on. | Usado só quando {other} está ligado. |
| `inspector.needsTiles` | Needs the tiles input connected to work. | Precisa da entrada tiles conectada para funcionar. |
| `inspector.showPort` | Show port | Mostrar porta |
| `inspector.blockIssues` | {count, plural, one {# problem in this block} other {# problems in this block}} | {count, plural, one {# problema neste bloco} other {# problemas neste bloco}} |
| `inspector.locked` | Restore or discard your unsaved changes before editing. | Restaure ou descarte suas alterações não salvas antes de editar. |
| `inspector.goToBanner` | Go to the banner | Ir para o aviso |
| `inspector.selectionList` | Selected blocks | Blocos selecionados |
| `inspector.tidySelection` | Tidy up selection | Organizar seleção |
| `inspector.delete` | Delete | Excluir |
| `inspector.connection` | Connection | Conexão |
| `inspector.unknownBlock` | Remove this block to edit the workflow. | Remova este bloco para editar o workflow. |
| `inspector.loadError` | Block settings could not be loaded. | Não foi possível carregar as configurações do bloco. |
| `inspector.model.label` | Model | Modelo |
| `inspector.model.choose` | Choose a model… | Escolha um modelo… |
| `inspector.model.option` | {name} · {size} | {name} · {size} |
| `inspector.model.summary` | {count, plural, one {# class} other {# classes}} · imported {date} | {count, plural, one {# classe} other {# classes}} · importado em {date} |
| `inspector.model.empty` | No model yet. Import an ONNX detection model to use this block. | Nenhum modelo ainda. Importe um modelo de detecção ONNX para usar este bloco. |
| `inspector.model.openModels` | Open Models | Abrir Modelos |
| `inspector.model.openInModels` | Open in Models | Abrir em Modelos |
| `inspector.model.missing` | Missing model ({id}) | Modelo ausente ({id}) |
| `inspector.model.loadError` | Could not load the models. | Não foi possível carregar os modelos. |
| `inspector.classes.addClass` | Add class | Adicionar classe |
| `inspector.classes.create` | Create class “{name}” | Criar classe “{name}” |
| `inspector.classes.confirmCreate` | Add “{name}” to the project's classes? | Adicionar “{name}” às classes do projeto? |
| `inspector.classes.moveUp` / `moveDown` / `remove` | Move {name} up · Move {name} down · Remove {name} | Mover {name} para cima · Mover {name} para baixo · Remover {name} |
| `inspector.classes.emptySet` | No classes yet. Add the classes this model finds. | Nenhuma classe ainda. Adicione as classes que este modelo encontra. |
| `inspector.classes.all` | All classes of this block | Todas as classes deste bloco |
| `inspector.classes.only` | Only these | Só estas |
| `inspector.classes.tickOne` | Tick at least one class, or choose All. | Marque pelo menos uma classe ou escolha Todas. |
| `inspector.classes.showOthers` | {count, plural, one {Show the other one (#)} other {Show the others (#)}} | {count, plural, one {Mostrar a outra (#)} other {Mostrar as outras (#)}} |
| `inspector.classes.notUpstream` | Not found by the blocks before this one | Não encontrada pelos blocos antes deste |
| `inspector.classes.noUpstream` | Connect a block that finds classes first, such as Detect. | Conecte antes um bloco que encontre classes, como Detectar. |
| `inspector.classes.filter` | Filter classes | Filtrar classes |
| `inspector.classes.selectAll` / `clear` | Select all · Clear | Selecionar todas · Limpar |
| `history.changeParam` | Change {param} on {block} | Alterar {param} em {block} |
| `history.resetParam` | Reset {param} on {block} | Voltar {param} ao padrão em {block} |
| `history.resetAll` | Reset all params on {block} | Voltar todos os parâmetros ao padrão em {block} |
| `history.rename` | Rename {block} | Renomear {block} |
| `history.addClass` / `moveClass` / `removeClass` | Add class {name} to {block} · Move class {name} in {block} · Remove class {name} from {block} | Adicionar a classe {name} a {block} · Mover a classe {name} em {block} · Remover a classe {name} de {block} |
| `history.undone` / `redone` | Undone: {action} · Redone: {action} | Desfeito: {action} · Refeito: {action} |

## 8. Accessibility (WCAG 2.2 AA)

### 8.1 Regions and focus order

Landmarks: toolbar (`role="toolbar"`, roving tabindex, arrow keys between buttons), palette
(`<nav>` "Blocks"), canvas (`role="application"` with `aria-roledescription="workflow canvas"` and a
visible keyboard-help hint on its first keyboard focus — `:focus-visible` only, never after a click; it lets
clicks through and closes when the focus moves into a block), inspector (`<aside>` "Block settings"), bottom panel
(`<section>` "Issues and test").

Tab order: page tabs → toolbar → palette search → palette list → canvas → inspector → bottom panel.
**F6 / Shift+F6** jump between these regions (Esc from a popover returns to the canvas). Inside the
canvas, Tab moves through **nodes in topological order** (not DOM or screen order), then edges;
the focused node scrolls into view.

### 8.2 Keyboard shortcuts

Physical keys (`event.code`), listed in the `?` dialog, remappable later (01-product §6). Single-key
shortcuts work only when focus is in the canvas (WCAG 2.1.4), never inside text fields.

| Keys | Action | Where |
|---|---|---|
| `?` | Show shortcuts | everywhere except fields |
| F6 / Shift+F6 | Next / previous region | everywhere |
| `/` or `A` | Quick add block | canvas |
| Tab / Shift+Tab | Next / previous block, then edges | canvas |
| Enter | On a block: open inspector (focus first field). On a port: connect list | canvas |
| → / ← inside a node | Move between ports (inputs, then outputs) | node |
| Esc | Close popover → clear selection → leave port focus | canvas |
| Arrow keys | Move selected blocks 8 px (Shift: 40 px); with nothing selected, pan | canvas |
| Delete / Backspace | Delete selection | canvas |
| Ctrl/⌘+A | Select all blocks | canvas |
| Ctrl/⌘+Z · Ctrl/⌘+Shift+Z · Ctrl+Y | Undo · redo · redo | editor |
| Ctrl/⌘+D | Duplicate selection (new ids, no edges to outside); the copies keep their layout, go to the nearest free spot 24 px clear of every block (never over the originals) and are panned into view | canvas |
| `+` / `-` / `0` / `1` | Zoom in / out / 100 % / fit | canvas |
| Shift+L | Tidy up | canvas |
| Ctrl/⌘+S | Save version (opens the dialog); works in text fields too | editor (overrides the browser) |
| Ctrl/⌘+Enter | Run test | editor, when an item is picked |
| Ctrl/⌘+Shift+L | Toggle list view | editor |

### 8.3 Screen-reader list view

`view=list` replaces the canvas with an accessible outline (also the phone view, read-only there):
an ordered list of blocks in topological order; each item is a heading "3. Detect vehicles — Detect,
1 issue" followed by "Inputs: image from Slice (SAHI) › tiles. Outputs: detections to Stitch ›
detections." and buttons **Settings**, **Connect…** (the §4.2 popover), **Delete**, **Show on
canvas**. Issues and test status are part of each item's text. Adding a block from the palette in
list view inserts it after the focused item. This is a full editing path, not a summary.

Live region (polite): connections made/removed, blocks added/deleted, validation result ("2 issues"
only when the count changes), save result, test progress at most every 2 s and its end.

Each node is `role="group"` with `aria-label` "{title}, {block type}, {n} issues, {status}";
ports are buttons with `aria-label` "{port} {input|output} ({kind}), {connected to …|not
connected}".

### 8.4 Contrast and size

- Text on nodes: `--text` / `--text-2` on `--bg-surface` (existing pairs, already AA).
- Non-text (WCAG 1.4.11, 3:1): port glyphs, edges (`--edge`), node borders against `--bg-canvas`,
  and the issue ring. New tokens below must pass 3:1 against `--bg-surface` and `--bg-canvas` in
  both themes and in high contrast; add them to the existing token contrast test.
- Focus ring: existing `--focus-ring`, `--focus-width`, `--focus-offset`; never removed on the canvas.
- Minimum text on the canvas is `--text-xs` at 100 % zoom; below 60 % zoom node text is replaced by
  the title only, and the list view is suggested in the zoom tooltip.
- Touch targets: toolbar and palette 44 px; ports 44 px hit area under coarse pointers.

### 8.5 Reduced motion

Under `prefers-reduced-motion: reduce`: no animated (moving-dash) edges, Fit/Show me jump instead of
animating, Running uses a static icon, toasts and drawers appear without sliding. Default motion
uses `--dur-base` with `--ease-out`; no animation longer than 300 ms.

## 9. Light and dark: tokens

All colours come from `tokens.css` roles. Existing roles reused: `--bg-canvas` (canvas
background), `--bg-surface` (nodes, palette, inspector), `--bg-surface-2` (toolbar, bottom panel),
`--bg-selected` (selected node title, selected palette row), `--border` (node border), `--accent`
(compatible ports, selected edge), status roles for test status and issues, `--shadow-popover`
(connect list, quick add).

New tokens (semantic roles, each `light-dark()`, with high-contrast overrides):

| Token | Purpose | Starting value (to tune with the contrast test) |
|---|---|---|
| `--canvas-dot` | Dot grid of the canvas (decorative, may be < 3:1) | `--gray-200` / `--gray-800` |
| `--edge` | Connection lines | `--gray-500` / `--gray-400` |
| `--port-pixels` | Ports of image, tiles, crops | new primitive `--teal-600` / `--teal-400` |
| `--port-regions` | Ports of detections, instances | `--iris-600` / `--iris-300` (accent hue, but shape differs from the selection ring) |
| `--port-labels` | Ports of semantic_mask, classifications | new primitive `--violet-600` / `--violet-400` |
| `--port-values` | Ports of scalars, boolean | `--amber-700` / `--amber-400` |
| `--port-report` | Ports of report | `--gray-600` / `--gray-300` |
| `--node-w` | Node width | 240px |
| `--palette-w` | Palette width | 240px |
| `--inspector-w` | Inspector width | 360px |
| `--bottom-panel-h` | Default bottom panel height | 200px |

New primitives (`--teal-*`, `--violet-*`) go in the primitives layer, never used directly by
components. Hues are chosen to stay apart under deuteranopia and protanopia (teal vs violet vs amber
vs iris); shape and the written port name carry the meaning anyway. Thumbnails sit on
`--bg-surface-2` with a `--border` frame so images do not blend into either theme.

## 10. Split into pull requests

Each PR is small, merged at once; fixes go in the next one.

| Issue | Content | Needs from backend |
|---|---|---|
| **#62** Read-only canvas + palette | Route and layout regions (desktop, tablet overlays, phone list); load latest or `?v=`; nodes, ports (shape, colour, name), edges; version badge; zoom/pan/fit with URL state; Tab order of nodes; list view (read-only); palette by category with search (display and tooltips only, adding is #63); version picker (read-only, opens `?v=`); loading, load error, empty state without actions (`empty.pending`, see §3.1), read-only banners; light/dark/pt/en; new tokens | **Block catalog endpoint** (`GET /api/v1/blocks`: ref, category, ports with kind and required, params JSON Schema, i18n keys, icon, device) — none exists today |
| **#63** Edit + save | Add (drag, click, quick add, add after), connect (drag with highlighting and the keyboard/touch list), delete, multi-select, move, undo/redo, tidy up, duplicate; inspector form from the schema; live validation and issues on nodes/edges/ports/list with Show me; local draft, restore banner, leave guard; save dialog, 200/201, archived; conflict; empty state with templates; editable list view; shortcuts dialog | `base_number` on save and `workflow_version_conflict` (Q3) |
| **#64** Test on a sample | Bottom-panel strip, item picker, run/cancel, node statuses and thumbnails, Output tab, out-of-date marking, Activity entry, `/workflow/test` opening the editor | An endpoint that runs the current (possibly unsaved, valid) document on one item as an interactive activity and returns per-block status, time and a thumbnail (Q4) |

#63 is the largest. Suggested sub-split if it grows past ~600 changed lines: **63a** graph editing +
keyboard connect + undo, **63b** inspector form, **63c** validation, issues, draft, save, conflict.

## 11. Reviewer checklist (designer + UX/UI accept each PR)

Common to every PR:

- [ ] Matches the wireframe of its breakpoint at 1440, 1024, 800 and 375 px; nothing overflows at 320 px.
- [ ] Only tokens; new tokens are the ones in §9 (or added to this doc in the same PR).
- [ ] Light, dark and high contrast checked; non-text contrast ≥ 3:1 for ports, edges, borders.
- [ ] Every string from i18n, en and pt present; pt keeps English technical terms; ICU plurals.
- [ ] Status and kinds never colour only (icon/shape + word).
- [ ] Full keyboard path; focus visible; focus order of §8.1; F6 regions; no keyboard trap.
- [ ] Screen reader (NVDA + Firefox or VoiceOver + Safari) reads nodes, ports and the list view as in §8.3.
- [ ] Reduced motion honoured.
- [ ] URL state of §4.7: refresh restores, Back behaves.
- [ ] One primary button per region; dialogs Cancel first, primary last; Esc closes, focus returns.
- [ ] Empty, loading and error states present for what the PR adds.

#62:
- [ ] A saved template workflow (e.g. Slice → Detect → Stitch) renders without overlap and Fit frames it.
- [ ] Port shapes and names visible at 100 %; tooltips give kind and description.
- [ ] Palette search finds blocks by name, purpose and kind.
- [ ] Older version via `?v=` shows the read-only banner.
- [ ] Phone shows the read-only list.

#63:
- [ ] Build Image → Detect → Crop → Classify → Attach labels → Output and save it **with the mouse only** and **with the keyboard only** (issue #63 done-when); repeat with a screen reader.
- [ ] Incompatible drop refused with the reason; replace-connection and loop cases behave as §4.2.
- [ ] Every issue code in §7.4 shows on the right node/edge/port and in the list; Show me focuses it.
- [ ] Save refused with issues, explained; 201 and 200 toasts; conflict dialog; archived switch.
- [ ] Refresh mid-edit → restore banner → no work lost; leave guard text matches §7.2.
- [ ] Undo/redo covers add, connect, delete, move, param, template, tidy.
- [ ] Inspector: help under fields, Advanced closed, reset to default, errors linked to fields.
- [ ] 63b: every param of the 11 built-in blocks shows with the widget, unit, order and Advanced flag of §6.1.11; bounds and defaults come from the schema; an unknown param still renders.
- [ ] 63b: pt accepts `0,25`; the wheel never changes a value; ↑/↓ and Shift step and clamp.
- [ ] 63b: one undo step per field commit; Esc reverts uncommitted text; undo reveals the field; unparsable text is never committed.
- [ ] 63b: read-only and draft-lock look and announcements match §6.1.8; nothing is editable while the restore banner is up.
- [ ] 63b: Detect model slot: no-model empty state with Open Models, chosen, missing and load-error states.
- [ ] 63b: class lists: upstream options, "Show the others", no-upstream note, order of the class set by keyboard.

#64:
- [ ] Run on one image: every block shows status word, time and a thumbnail; Output tab draws on the full image.
- [ ] Skipped by a gate, cached, failed (with downstream "Not run"), cancelled and out-of-date states match §3.10.
- [ ] Progress announced politely, not more than every 2 s.

## 12. Patterns from other tools

| Tool | Copy | Avoid |
|---|---|---|
| Roboflow Workflows ([build guide](https://docs.roboflow.com/workflows/build/build-a-workflow), [blocks](https://docs.roboflow.com/workflows/blocks)) | Manual "Arrange now"; compatible inputs wired with help; explicit Save (no silent server autosave) | "Arrange automatically" moving blocks while editing; inputs chosen only in a form (the graph should stay the source of truth) |
| Node-RED ([wires](https://nodered.org/docs/user-guide/editor/workspace/wires), [workspace](https://nodered.org/docs/user-guide/editor/workspace/)) | Click port then click target (not only drag); quick-add that inserts a node already wired to the previous one; Delete on selected wires | Alt-drag "slice wires" and other hidden gestures without a menu alternative |
| Unreal Engine Details panel | Reset to default per property; an advanced section; edit conditions disable a field instead of hiding it | Editing many selected objects at once with "multiple values" (not needed at our size, D4) |
| n8n node view ([nodes](https://docs.n8n.io/workflows/components/nodes/)) | Parameters kept apart from node settings and notes | A modal node view that hides the canvas while editing |
| ComfyUI ([shortcuts](https://docs.comfy.org/interface/shortcuts)) | Search-to-add instead of browsing a long menu; per-node execution state and cached outputs | Adding only by double-click on the canvas (no keyboard path); dense, unlabelled sockets that rely on colour |

Also noted from 01-product §7: drag-to-connect with compatibility checks (Roboflow, NVIDIA Graph
Composer).

## 13. Product decisions (2026-12-24)

- **Q1** pt copy says **"bloco/blocos"** (a common word, not a technical term). Technical terms stay
  in English: workflow, NMS, SAHI, crop, embedding, score. Where this spec writes "block" in pt copy,
  read "bloco".
- **Q2** Saving an invalid graph is **refused** until the issues are fixed; the browser draft keeps the work.
- **Q3** Save sends `base_number`; a newer version answers `409 workflow_version_conflict` (backend part of #63).
- **Q4** Test on a sample **may run an unsaved draft**: the server validates it and sends the document
  and its hash to the worker (07-block-execution.md); no version is created.
- **Q5** The *Test on a sample* tab opens the editor with the test panel (one place).
- **Q6** Approved: React Flow (`@xyflow/react`, MIT) for the canvas and `@dagrejs/dagre` (MIT) for
  Tidy up, with bounded versions.
- **Q7** The block catalog endpoint is its own backend issue, #80, and lands before the canvas uses it.
