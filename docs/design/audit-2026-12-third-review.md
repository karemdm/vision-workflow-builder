# Design audit, third review — December 2026

> Status: **proposals for review**. Prepared with AI assistance on `main` at c35a3d5 (2026-12-26) as a third
> review after [audit-2026-12.md](audit-2026-12.md) and
> [audit-2026-12-second-opinion.md](audit-2026-12-second-opinion.md). Every item is a proposal for the project
> lead and a human designer; severity is the reviewers' judgement, not a measured outcome.

## 0. Scope after the pipeline redesign

[10-project-pipeline.md](10-project-pipeline.md) §0 retires today's stage pages: they become stage screens
opened from a project canvas. This review therefore skips per-page layout of pages that will be replaced
(placeholders, the wizard's template step, the Predict page layout) and looks only at what carries over:

- the **visual system** (type, spacing, radii, elevation, icons, motion) in `frontend/src/styles/`;
- **micro-interactions** in shared components, the editor graph layer (`graph/` in 10 §9.3) and the
  Activity queue (unchanged per 10 §1);
- **data density patterns** the new stage screens need (Data, Review grid, Predict results, Train
  versions) at hundreds to thousands of items, and the canvas with 15+ blocks;
- **Nielsen's 10 heuristics** as guidance for the specs in #172 (Home, canvas) and #173 (stage screens).

## 1. Method

- Real app from `main`, frontend built with `pnpm build` and served by the backend on a scratch workspace.
  Fictitious data only: five projects; in one, four folder imports (220 + 150 + 100 + 60 = 530 generated
  images, 640×480 to 1280×720) and a 6-second generated video (30 frames kept), so 5 tasks and 13 jobs; a
  synthetic ONNX detector (3 classes) and a synthetic classifier (3 classes); workflow version 1
  (Input → Detect → Output), version 2 (cascade: Detect → Class filter → Crop → Classify → Attach labels →
  Output, 7 blocks) and version 3 (17 blocks: Slice, two Detect, Stitch, two NMS, filters, Condition gate,
  two Crop, Classify, Attach labels); six prediction runs (220 and 150 images finished, four more queued to
  exercise the queue).
- Measured in the browser at 1440×900 with computed styles (font size, line height, row heights, tile
  sizes, icon render sizes, focus and selection styles) and by scanning every file in
  `frontend/src/styles/` for literal values, transitions, animations and interaction pseudo-classes.
- Comparison from product knowledge of Roboflow, CVAT, Label Studio, V7, Encord, Linear, Figma and
  Grafana (section 8). These were **not re-checked against current documentation** in this review; verify
  before citing them outside this document.
- Not covered: screen reader, Windows high contrast, real users, light vs dark beyond the tokens, the
  annotator (not built).

## 2. Grade and summary

**Grade: C+** for the parts that carry over (A = commercial grade). Token hygiene is genuinely good: every
font size, radius, shadow and colour in `styles/` goes through a token (0 literal font sizes, 0 literal
radii, 1 shadow token used 7 times, colour literals banned by a test). What holds the grade back is what
the tokens do not cover yet, and it matters more in the redesign, where the main screens are dense grids
and a canvas:

- **No density layer.** Every control has `min-height: var(--touch)` (44 px, used 46 times) whatever the
  pointer, so a one-line table row is 60 px and an Activity card 117 px. Dense pro tools sit at 28–36 px
  for mouse users and keep 44 px for touch.
- **No line-height scale.** Only three rules set `line-height`; everything else inherits 1.5, which gives
  off-grid lines (13 px → 19.5 px, 20 px heading → 30 px, while h1 is 28.8 px).
- **Interaction states are thin.** 20 `:hover`, 0 `:active`, 1 `:disabled` rule, 7 transitions in the whole
  app, no motion for drawers, dialogs or toasts; a selected block uses the same outline as keyboard focus.
- **The graph layer does not scale to the redesign.** At 17 blocks, Fit stops at the 25 % floor and the
  graph is still clipped; there is no minimap and no simplified node at low zoom.
- **Two thumbnail grids with two behaviours** (Data items: 24 per page, 134 px tiles, not focusable;
  Predict results: 50 per page, 84 px tiles, roving focus) and no selection or bulk model, which every
  curation and review screen in 10 §3 needs.

### Top five new changes

| # | Change | Why | Issue |
|---|---|---|---|
| 1 | A **density layer**: control height and row height tokens split from the touch target (`pointer: fine` 32 px controls, 36 px rows; `pointer: coarse` keeps 44 px) | 60 px table rows and 117 px Activity cards; a 1440×900 screen shows 6 jobs or 6 activities | #178 |
| 2 | One **`ThumbnailGrid` and `DataTable`** in `common/` with one paging model, a selection model (click, Shift range, Ctrl toggle, select page / all matching) and a bulk action bar, virtualised | Review, Curation, Annotate job lists and Predict results all need it; today two grids disagree | #179 |
| 3 | **Graph layer at scale**: lower zoom floor or fit that ignores it, a minimap, level-of-detail nodes below ~50 %, edge bundling for fan-out from Input | The project canvas (10 §7.2) reuses this layer; 17 blocks already do not fit | #180 |
| 4 | **Line-height and type roles** on a 4 px grid; stroke-compensated icons | Off-grid lines break row rhythm; icon strokes render at 1.33 / 1.67 / 2.67 px depending on size | #176 |
| 5 | **State and motion tokens**: press state, selected ≠ focus, a three-step duration scale, overlay enter/exit, a loading/spinner token | Nothing gives press feedback; selection and focus look identical on the canvas | #177 |

## 3. Visual system

### 3.1 What was measured

| Dimension | Tokens | Used in `styles/` | Verdict |
|---|---|---|---|
| Type size | 12 / 13 / 14 / 16 / 20 / 24 px | `--text-sm` 33×, `--text-xs` 18×, `--text-md` 9× (+ body), `--text-lg` 4×, `--text-xl` 3×, `--text-2xl` 1× | Bottom crowded: 12/13/14 are three steps 1 px apart; 13 and 14 are used for the same roles (table cell 14, header 13, drawer meta 13) |
| Line height | `--leading-tight` 1.2, `--leading-normal` 1.5 | Set in 3 rules; inherited elsewhere | Off the 4 px grid (19.5, 28.8, 30 px); headings inconsistent (h1 1.2, h2 1.5) |
| Weight | 400 / 500 / 600 | medium 22×, semibold 21×, regular 2× | Fine; medium and semibold compete for "label" vs "title" |
| Spacing | 4 px scale 0–48 | All paddings and gaps tokenised | Good; missing a 2 px step forces `calc()` and literal 2 px borders |
| Radius | 6 / 8 / 12 / full | md 40×, sm 30×, full 5×, lg 2× | Good; sm vs md has no rule (buttons 6, cards and nodes 8, inputs mixed) |
| Elevation | `--shadow-popover` only | 7 uses (popover, drawer, dialog, canvas controls, toasts) | One level for five layers; dark mode relies on weak borders (audit 1 §5 noted the gap; table 3.2 gives values) |
| Icons | 16 / 20 / 32 px | 32× sm, 24× md, 4× lg; lucide default stroke 2 on a 24 grid | Rendered stroke varies with size (1.33 px at 16, 1.67 at 20, 2.67 at 32); no 24 px step although 24 is the icon's native grid |
| Motion | `--dur-fast` 120, `--dur-base` 180, one easing | 7 transitions (button background, sidebar width, a fade, an inspector flash); 1 spinner at a literal `1s linear` | Reduced motion handled (6 media queries); no enter/exit motion for overlays |
| Interaction states | — | 20 `:hover`, 0 `:active`, 14 `:focus-visible`, 1 `:disabled`, 1 `aria-busy` | No press state anywhere; disabled is opacity only |

### 3.2 Token drift

Values that bypass the scale or that the scale does not cover. "Nearest token" is the closest existing one;
"proposal" is where a new token would fit.

| Value found | File | Nearest token | Proposal |
|---|---|---|---|
| line-height 19.5 px (13 px × 1.5, inherited) | `base.css:20` via body | none | `--leading-sm: 20px` paired with `--text-sm` |
| line-height 28.8 px (h1 24 px × 1.2) | heading rule using `--leading-tight` | none | `--leading-2xl: 32px` |
| line-height 30 px (h2 20 px × 1.5, inherited) | `base.css:20` via body | none | `--leading-xl: 28px` |
| `min-height: var(--touch)` (44 px) on every control, 46 uses | `components.css`, `data.css`, `layout.css`, `workflow*.css` … | `--touch` | `--control-h` 32 px on `pointer: fine`, 44 px on `coarse`; keep `--touch` for hit areas |
| `min-height: 28px` | `workflow-canvas.css:150` | `--space-8` (32) | `--control-h-sm: 28px` |
| port handle 12 × 12 px | `workflow-canvas.css:173-174, 206-207`; `workflow-edit.css:271` | `--space-3` (12) by coincidence | `--port-size: 12px` |
| dot 6 × 6 px | `workflow-inspector-fields.css:31-32` | `--radius-sm` (6) by coincidence | `--dot-size: 6px` or 8 px (`--space-2`) |
| `min-width: 260px` | `components.css:289` | `--palette-w` (240) | `--menu-w: 256px` |
| `min-width: 200px` | `workflow-edit.css:134` | `--sidebar-w-tablet` (200) by coincidence | `--menu-w` |
| widths 480 px, 1200 px, 640 px, 32 rem, 60 rem, 12 / 16 / 18 rem | `layout.css:101, 219`; `data.css:165`; `predict-detail.css:31`; `projects.css:173`; `workflow-sample.css:65, 74, 184` | `--measure` (70ch), `--dialog-w` (520) | Three units for one idea; `--page-w-narrow/-default/-wide` (#153 covers page width; this adds the unit rule) |
| `stroke-width: 2` / `1.5` / `3` | `workflow-canvas.css:44, 54, 211`; `workflow-edit.css:42, 46` | none | `--stroke-thin: 1.5`, `--stroke: 2`, `--stroke-strong: 3`, reused for icons |
| 2 px borders and outlines | `workflow-inspector.css:85`; `data.css:200`; `workflow-edit.css:17` | `--border-width` (1), `--focus-width` (3) | `--border-width-strong: 2px` (also what high contrast sets) |
| `opacity: 0.6` / `0.4` | `components.css:28`; `projects.css:58`; `workflow-sample.css:85`; `workflow-edit.css:27`; `predict-detail.css:182` | none | Explicit disabled colour roles (#150 C4) and `--opacity-inactive` for "not compatible" |
| `animation: … 1s linear infinite` | `workflow-sample.css:163` | `--dur-base` | `--dur-loop: 1000ms`, one shared `Spinner` |
| `transform: scale(1.5)` with no transition | `workflow-edit.css:16` | `--dur-fast` | Animate with `--dur-fast`; static under reduced motion |
| breakpoints 639 / 640 / 1023 / 1024 px repeated in 12 media queries; one container query at 320 px | `layout.css`, `predict*.css`, `projects.css`, `workflow*.css`, `data.css` | — (custom properties do not work in media queries) | A breakpoint table in `tokens.css` comments and a lint rule listing the allowed values |
| `--bg-selected` and `--accent-soft` both `iris-50 / iris-900` | `tokens.css:160, 172` | — | Keep both roles but give selection its own stronger value (#150 C3) |
| lucide stroke 2 at every size | all `*.tsx` icons | — | `absoluteStrokeWidth` with 1.5 px, or stroke 1.5 at 16 px and 2 at 20 px+ |

### 3.3 Rhythm and alignment

- With 13 px / 19.5 px text, a table row with 8 px padding is 35.5 px plus the 44 px control minimum, so
  rows land on 60.4 px (measured on Data › tasks); thumbnails and rows never share a baseline grid.
  A 4 px line-height grid (16 / 20 / 20 / 24 / 28 / 32 for 12 / 13 / 14 / 16 / 20 / 24) fixes this
  without changing sizes.
- Numbers use `tabular-nums` (good) but are left-aligned in tables ("220 itens", "0 de 5"); right-align
  numeric columns so magnitudes line up.
- Section titles are 20 px (h2) and 16 px (`--text-lg`) on different screens for the same level; a
  named role table (page title 24/32, section 16/24 semibold, label 13/20 medium, meta 12/16) settles it.

## 4. Micro-interactions

| ID | Sev | Finding and evidence | Proposal | Issue |
|---|---|---|---|---|
| M1 | M | No press state: 0 `:active` rules; buttons, tiles, palette rows and nodes give hover feedback only | `:active` darkens one step (`--accent-press`, `--bg-press`) with `--dur-fast`; tiles scale 0.98 | #177 |
| M2 | H | A selected block uses `outline: var(--focus-width) solid var(--focus-ring)` (`workflow-canvas.css:84`), the same as keyboard focus; with focus on one block and another selected, both look identical | Selection = accent border + tinted head; focus = the ring only. Same rule for selected tiles and rows | #177 |
| M3 | M | Drawers, dialogs, toasts and popovers appear and vanish without motion; the sidebar width animates, so motion is inconsistent | Enter 180 ms ease-out (fade + 8 px slide from the edge), exit 120 ms; none under reduced motion | #177 |
| M4 | L | Spinner at a literal `1s linear`; progress uses native `<progress>` 8 px high with no percentage | One `Spinner` and one `ProgressBar` (value + label) in `common/` | #177 |
| M5 | M | Compatible port glyph jumps to `scale(1.5)` with no transition; incompatible ports fade to 0.4 instantly | Animate scale and opacity with `--dur-fast`; keep the outline as the non-motion cue | #180 |
| M6 | M | Activity reorder by drag has `cursor: grab` only: no grip icon, no "dragging" style, no drop indicator line, no announcement after a drop | Grip handle, lifted card while dragging (`--shadow-raised`), a 2 px accent insertion line, polite "Moved to position 2 of 3" | #181 |
| M7 | M | The disabled "Move up" on the first waiting activity is `aria-disabled` + opacity 0.6 on a ghost icon button and looks the same as the enabled one next to it | Hide the impossible move or use the disabled text role; tooltip says why | #181 |
| M8 | L | Hover on table rows works (row tint), but rows are not clickable as a whole and the cursor stays default | Whole-row link target with the name as the accessible link, as in Linear | #179 |

## 5. Data density at scale

Measured with 530 images and 220-image runs; the redesign multiplies these screens (Review grid, Curation
findings, Annotate job lists, Predict results, Train versions).

| ID | Sev | Finding and evidence | Proposal | Issue |
|---|---|---|---|---|
| G1 | H | Two grids, two behaviours: Data items 24 per page, 134 px tiles, a caption block (file name + "Imagem") taking ~30 % of the tile, not focusable or selectable; Predict results 50 per page, 84 px tiles, roving focus with arrows/Home/End. Six page sizes across lists (12, 20, 20, 24, 25, 50) | One `ThumbnailGrid` (roving focus, density switch S/M/L = 96/144/200 px, caption on hover or as an option, page size = columns × rows) used by every stage screen | #179 |
| G2 | H | No selection or bulk model anywhere: curation needs exclude / restore / accept / reject on hundreds of items at once (10 §2.4, §3.9) | Click selects, Shift extends, Ctrl/Cmd toggles, `Ctrl+A` selects the page then offers "Select all 220 matching"; a sticky bulk bar shows the count and the actions; Esc clears | #179 |
| G3 | M | Cursor pagination with "Next page" only: 220 items = 10 page loads, 10,000 items = 417; position is lost when a filter changes | Virtualised continuous scroll over the cursor API (prefetch the next page at 75 %), a position readout "1,240–1,290 of 10,000", and jump to a job or task | #179 |
| G4 | M | Thumbnails: 256 px source shown at 134 px or 84 px, no `srcset`, `decoding` auto; lazy loading works | Request the size closest to the tile × devicePixelRatio; `decoding="async"`; a fixed aspect box with a skeleton so the grid never shifts | #179 |
| G5 | M | Tables: 60 px rows, non-sticky header, no sortable columns (no `aria-sort`), numbers left-aligned | `DataTable` with 36 px rows on `pointer: fine`, sticky header, sortable columns with `aria-sort`, right-aligned numbers, column visibility for wide tables (Train versions, runs) | #178, #179 |
| G6 | M | Activity cards 92–152 px tall: 6 fit in a 900 px drawer; four queued runs already push "Done" out of view | Compact row (title, status, progress inline, actions on hover/focus) at ~48 px; expand on click | #181 |
| C1 | H | Canvas with 17 blocks: Fit stops at `MIN_ZOOM = 0.25` (`workflow/viewport.ts:4`) and the graph is still clipped on both sides at 1440×900; node titles render at 3.5 px | Let Fit go below the manual floor (or floor 0.1), add a minimap (React Flow `MiniMap`), and **level-of-detail** nodes below 50 %: icon + name + state chip only, ports hidden | #180 |
| C2 | M | dagre `rankdir: LR` puts 10 ranks in a row; the Input block fans out 6 edges that overlap into one thick bundle across the graph | Route long edges from a shared source as a bus (one trunk, short branches) or offer TB layout for deep graphs; highlight a block's edges on hover | #180 |
| C3 | L | No canvas search: finding "the second Crop" in 17 blocks needs panning | `Ctrl+F` on the canvas reuses quick-add's combobox to jump to a block | #180 |

## 6. Nielsen's 10 heuristics

Severity 0–4 (0 no problem, 1 cosmetic, 2 minor, 3 major, 4 catastrophe). Rated on the surfaces that carry
over, written as guidance for the #172 and #173 specs.

| # | Heuristic | Surface and evidence | Sev | Guidance for the new screens |
|---|---|---|---|---|
| 1 | Visibility of system status | Activity shows running/waiting/done with progress; but selection and focus look the same on the canvas (M2) and a long grid gives no position (G3) | 3 | Every node shows state chip + key count (10 §7.2 already says so); grids show "n selected · position of total" |
| 2 | Match with the real world | Raw kinds and port ids already filed (#149, #164); density words ("job", "task") are consistent | 2 | Stage screens use the glossary of 10 §2.1 and a pt glossary test |
| 3 | User control and freedom | Undo in the editor; exclusions reversible by design; no Esc to clear a selection because there is no selection; no undo for a queue move | 2 | Bulk actions are undoable for a few seconds ("12 excluded · Undo"), Esc clears selection, queue moves undoable |
| 4 | Consistency and standards | Two grids with different focus, paging and tile size (G1); six page sizes; selection = focus styling (M2) | 3 | One `ThumbnailGrid`, one `DataTable`, one selection style across stages |
| 5 | Error prevention | Validation on save, compatible-port highlighting during a drag; bulk delete has no impact preview yet | 2 | Bulk destructive actions show a delete-impact preview (10 §3.9) before confirming |
| 6 | Recognition rather than recall | Palette with help text, shortcuts dialog; at 25 % zoom block names are unreadable so the user must remember the graph (C1) | 3 | Level-of-detail nodes and a minimap; canvas search |
| 7 | Flexibility and efficiency | Keyboard model in the editor and roving focus in the results grid are strong; no Shift-range, no `Ctrl+A`, no density switch, no sort | 3 | Expert accelerators listed in G2/G5; J/K to move between items in full-screen viewers |
| 8 | Aesthetic and minimalist design | Calm palette and tokens; 44 px controls and captions on every tile waste space at desktop sizes | 2 | Density layer (#178); captions optional |
| 9 | Help users recover from errors | Error banners with "Try again"; the disabled reorder arrow gives no reason (M7) | 1 | Disabled controls explain why in a tooltip, or are hidden |
| 10 | Help and documentation | Shortcuts dialog and per-block help; nothing explains bulk or keyboard selection because neither exists | 1 | The shortcuts dialog lists grid and canvas keys per screen |

## 7. New findings summary

| ID | Sev | Area (survives the redesign) | Proposal | Issue |
|---|---|---|---|---|
| V1 | M | Type: line heights off the 4 px grid; 12/13/14 crowding; no named roles in use | Line-height pairs and role tokens (§3.3) | #176 |
| V2 | L | Icons: stroke varies with size; no 24 px step | Absolute stroke 1.5 px or per-size stroke; `--icon-xl` 24 | #176 |
| V3 | M | Elevation: one shadow for five layers | `--shadow-raised` (cards while dragged, canvas controls), `--shadow-popover`, `--shadow-overlay` (drawer, dialog); dark mode adds a 1 px top highlight | #177 |
| V4 | H | Density: control height tied to the 44 px touch target | Density tokens by pointer type | #178 |
| M1–M4 | H/M | States and motion | §4 | #177 |
| M5, C1–C3 | H/M | Graph layer at scale | §5 | #180 |
| G1–G5, M8 | H/M | Grids and tables | §5 | #179 |
| M6, M7, G6 | M | Activity queue | §4, §5 | #181 |

## 8. How dense tools solve the same problems

From product knowledge, not re-checked in this review; no assets copied.

| Pattern | Seen in | Takeaway |
|---|---|---|
| Thumbnail size slider and keyboard multi-select in a dataset grid | V7, Roboflow, Encord | Density switch and Shift/Ctrl selection are table stakes for curation (#179) |
| Grid ↔ table toggle with column chooser and saved filter tabs | Label Studio Data Manager | One data source, two views; column visibility for wide model/version tables |
| Embedding map next to the grid, select a cluster to filter the grid | Encord, CL's `projection.py` (10 §3.6) | The Outliers/Duplicates screens should link map selection to the grid selection model |
| Task list with a preview image and a progress bar per row | CVAT | Add a progress bar to task/job rows instead of "0 de 5" text |
| 32–36 px list rows, `j`/`k` to move, `x` to select, a floating bulk bar | Linear | Desktop density and keyboard selection without losing touch support on coarse pointers |
| 11–12 px UI text, 28–32 px controls, panels collapse to icons, canvas fills the window | Figma | Editor chrome should shrink, not the canvas (#147 already asks for the layout) |
| Sticky table headers, per-column sort, row density setting, panels that simplify when small | Grafana | Sticky headers and level-of-detail rendering for small panels and low zoom |
| Minimap, node search and a bird's-eye view for big graphs | Node-based editors in general (e.g. ComfyUI, Unreal Blueprints) | Minimap + search + LOD before graphs reach 20 blocks (#180) |

## 9. Where I differ from reviews 1 and 2

- **Density is the main gap, not layout.** Review 1 asked for a page template (#153) and review 2 for
  closing the core loop; both still hold, but with the redesign most new screens are grids and a canvas,
  and the 44 px everywhere rule will make all of them look sparse. The density layer should come before
  the stage-screen specs are frozen.
- **Selection vs focus.** Reviews 1–2 found the focus ring good (it is). The same ring also marks
  selection on the canvas; that is a new conflict, and it will spread to grids unless the shared
  selection style is defined now.
- **Thresholds (I2).** Review 2 preferred the number field with an optional slider. I agree, and add: on
  dense inspectors a number field with a 4 px inline bar showing the value is enough; a full slider
  only where the user scrubs (score range in bulk accept).
- **Elevation.** Review 1 proposed 2–3 steps; I propose the concrete three roles in V3 and tie
  `--shadow-raised` to drag feedback, so elevation has a behavioural meaning, not only depth.
- **Icons in pt.** No disagreement; icon sizes are fine, the stroke is what drifts.

## 10. Issues filed and comments

| Issue | Title | Severity |
|---|---|---|
| #176 | Type roles with line heights on a 4 px grid; stroke-compensated icons | Medium |
| #177 | State and motion tokens: press, selected vs focus, overlays, elevation roles, spinner | High |
| #178 | Density tokens: control and row height by pointer type | High |
| #179 | Shared ThumbnailGrid and DataTable with selection, bulk actions and virtualised paging | High |
| #180 | Graph layer at scale: fit below the zoom floor, minimap, level-of-detail nodes, edge bundling, canvas search | High |
| #181 | Activity queue: drag feedback, compact rows, clear disabled moves | Medium |

Comments with input for the specs: #172 (canvas: LOD, minimap, selection vs focus, state chips, Home list
density), #173 (stage screens: grid, selection, bulk, density, table rules), #150 (disabled icon buttons,
selection role), #153 (width unit rule).
