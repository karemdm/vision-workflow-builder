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
- **Start with a blank canvas** (link-style button) adds one *Image* input block and opens the
  palette, so the first step is visible ("Add the next block").
- Palette and inspector are hidden while empty, so the screen has one decision.

**How the first version is made** (proposal, issue #112; lands with the save flow of #63c): the template or the
blank canvas is an unsaved draft of "version 0" (the local draft of §3.5 keeps it, with no base version). The
toolbar shows "Draft (not saved)" and **Save version** opens the §3.8 dialog titled "Save version 1"; the request
carries no `base_number`, and if another tab saved version 1 meanwhile the server answers
`workflow_version_conflict` and the §3.9 dialog offers "Save as version 2". After the 201 the editor reloads as
version 1 (latest). Until #63c ships, the empty state has no actions and says so: "This project has no workflow yet.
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

- Every edit updates a **local draft** in `localStorage`, key `vwb.workflowDraft.<projectId>`, with
  the base version number and the time (adapt `projects/wizardDraft.ts` / `useWizardDraft.ts`).
  The toolbar shows "● Unsaved changes" and, after the write, "Draft kept on this device 10:42"
  as its tooltip/description. (01-product §3.4 calls this "autosave"; it is a device draft, not a
  server version.)
- On load, if a draft exists for this project: banner "You have unsaved changes from 10:42 (based on
  version 3)." **Restore** · Discard. If its base is older than the latest version, the banner adds
  "Version 4 was saved since." Restore keeps base v3 (no automatic merge onto v4) and saving then
  goes through the conflict flow (§3.9).
- **Leave guard**: leaving the route (sidebar, tab, Back, closing the window) with unsaved changes
  opens the existing `projects/LeaveDialog.tsx` via `useLeaveGuard`: "Leave the editor? Your changes
  are kept on this device and you can restore them later." Cancel · **Leave**. Because the draft is
  kept, the guard is informative, not a data-loss warning; `beforeunload` is set only while a save
  is in flight.
- The draft is deleted after a successful save, after Discard, and when it equals the base version.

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
- `validation`: shows the translated message in the dialog; nothing is lost.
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
  typed in one field is one step (coalesced until the field loses focus). Moves are one step per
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

The block catalog gives each block's params JSON Schema (02-workflow-engine §1). One field component
per schema shape, using the existing `data/FormField.tsx` (label, help, error):

| Schema | Widget |
|---|---|
| `boolean` | checkbox (label right) |
| `integer` / `number` with min and max | number input with unit suffix from `x-unit` (px, %, s); a range slider is added only when `x-widget: slider` |
| `number` 0–1 called a threshold or score | number input showing 0–1 and a "= 25 %" hint |
| `enum` ≤ 5 values | radio group; > 5 → select |
| `string` | text input; `maxLength` shows a counter |
| `array` of enum | checkbox list (class filters use the class set) |
| class set (model slot) | class chips from the project catalog with "Add class" (writes the project catalog through the existing classes API only after confirmation) |
| model source (model slot) | select: Foundation model · Trained in this project · Imported weights, then the version; empty list says "No model yet — Open Models" |
| `object` | fieldset with legend, fields nested one level; deeper levels as a collapsed "Advanced" disclosure |

- Label = translated `title` (i18n key from the manifest), help = translated `description`, shown
  under the field (not only in a tooltip). Jargon (NMS, SAHI, IoU, WBF) gets the glossary tooltip on
  first use (01-product §6).
- Defaults are filled in; a changed value shows a small "Reset to default" link.
- Fields marked `x-advanced` go under an "Advanced" disclosure, closed by default (newcomers see
  3–5 fields).
- **Validation**: the client checks the schema on blur (required, min, max, pattern) and shows the
  message under the field at once; server issues with this `node_id` (and `workflow_invalid_params`)
  appear under the matching field when the location points to one, else at the top of the tab.
  The field gets `aria-invalid` and `aria-describedby`; typing never blocks (an invalid value stays
  in the draft and is reported).
- Above the form: title field (node label), block name, category, version, "What it does" (one
  sentence) and a link "Learn more" to the docs page of the block.
- Tabs inside the inspector: **Params** · **Output** (after a test, §6.3) · **Ports** (list of
  inputs/outputs with their connections and the Connect / Disconnect actions — a second keyboard
  path for §4.2).
- Nothing selected: workflow summary (blocks, model blocks, version, note), and a hint "Select a
  block to change it."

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
| `draft.restorePrompt` | You have unsaved changes from {time} (based on version {number}). | Você tem alterações não salvas de {time} (baseadas na versão {number}). |
| `draft.newerSaved` | Version {latest} was saved since. | A versão {latest} foi salva depois disso. |
| `draft.restore` | Restore | Restaurar |
| `draft.discard` | Discard | Descartar |
| `leave.title` | Leave the editor? | Sair do editor? |
| `leave.body` | Your changes are kept on this device and you can restore them later. | Suas alterações ficam guardadas neste dispositivo e você pode restaurá-las depois. |
| `leave.confirm` | Leave | Sair |
| `save.title` | Save version {number} | Salvar versão {number} |
| `save.body` | A saved version never changes. Labels and models stay tied to the version they were made on. | Uma versão salva nunca muda. Rótulos e modelos ficam ligados à versão em que foram feitos. |
| `save.note` | Note (optional) | Nota (opcional) |
| `save.saving` | Saving… | Salvando… |
| `save.done` | Version {number} saved. | Versão {number} salva. |
| `save.unchanged` | No changes since version {number}. Nothing was saved. | Nenhuma alteração desde a versão {number}. Nada foi salvo. |
| `save.fixFirst` | {count, plural, one {Fix # issue before saving.} other {Fix # issues before saving.}} | {count, plural, one {Corrija # problema antes de salvar.} other {Corrija # problemas antes de salvar.}} |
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
| Ctrl/⌘+S | Save version (opens the dialog) | editor (overrides the browser) |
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

#64:
- [ ] Run on one image: every block shows status word, time and a thumbnail; Output tab draws on the full image.
- [ ] Skipped by a gate, cached, failed (with downstream "Not run"), cancelled and out-of-date states match §3.10.
- [ ] Progress announced politely, not more than every 2 s.

## 12. Patterns from other tools

| Tool | Copy | Avoid |
|---|---|---|
| Roboflow Workflows ([build guide](https://docs.roboflow.com/workflows/build/build-a-workflow), [blocks](https://docs.roboflow.com/workflows/blocks)) | Manual "Arrange now"; compatible inputs wired with help; explicit Save (no silent server autosave) | "Arrange automatically" moving blocks while editing; inputs chosen only in a form (the graph should stay the source of truth) |
| Node-RED ([wires](https://nodered.org/docs/user-guide/editor/workspace/wires), [workspace](https://nodered.org/docs/user-guide/editor/workspace/)) | Click port then click target (not only drag); quick-add that inserts a node already wired to the previous one; Delete on selected wires | Alt-drag "slice wires" and other hidden gestures without a menu alternative |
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
