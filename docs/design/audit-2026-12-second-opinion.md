# Design audit, second opinion — December 2026

> Status: **proposals for review**. Prepared with AI assistance on `main` at 53126d0 (2026-12-26) as an
> independent second opinion on [audit-2026-12.md](audit-2026-12.md). The reviewers walked the app and wrote
> their own findings first, then read the first audit and its issues (#147–#159). Every item is a proposal for
> the project lead and a human designer; severity is the reviewers' judgement, not a measured outcome.

## 1. Method

- Real app from `main`: frontend built with `pnpm build` and served by the FastAPI backend on a scratch
  workspace. Fictitious data only: a seeded project with classes vehicle and person, 24 generated images, a
  6-second generated video (30 frames kept), a 422-byte synthetic ONNX detector, workflow version 1
  (Input → Detect → Crop → Detect on crops → Output) saved through the API, and one batch prediction run that
  was cancelled and resumed. A second project was created through the wizard from scratch.
- Two personas, eight tasks each: a **newcomer** research student (wizard, defaults, no API) and an **expert**
  CV engineer who runs many projects (seeded project, keyboard, list view).
- Accessibility pass on every built screen: accessibility tree (browser `read_page`), a script that lists
  headings, landmarks, unnamed controls, small targets and live regions, a 40-stop Tab walk through the
  editor, contrast computed from `frontend/src/styles/tokens.css`, light and dark, pt and en, 320 / 375 / 768 /
  1211 / 1280 / 1440 px.
- Not covered: a real screen-reader session (NVDA, VoiceOver), Windows high-contrast mode, real users, and
  screens that are still placeholders (annotator, train, results).

## 2. Grade and summary

**Grade: C** (A = commercial grade; the first audit gave C+). We agree with the first audit that the foundation
(tokens, keyboard model, phone strategy, honest status badges) is above most open-source CV tools. We grade
half a step lower because we measured at the **task** level: a newcomer cannot get past "import data" — the
template is not applied, the editor cannot create a first version, "Test on a sample" is a toast, and a
finished run has no viewer and no export in the UI although the backend serves CSV and JSON Lines. An expert
with a seeded workflow finishes three of eight tasks cleanly. Layout polish (#152, #153, #156) matters less than
closing the loop create → import → workflow → test → predict → read → export.

### Top five changes

| # | Change | Why | Where |
|---|---|---|---|
| 1 | Sequence work to close the core loop first: template saved as version 1 (#66), first version from the editor, result viewer and the whole-run export menu (backend B4 already exists) before page-template polish | Newcomer stops at step 3 of 8; expert cannot export a finished run from the UI | #151, #155 comment, #65 |
| 2 | Make blocks identifiable: unique default names ("Detect 2"), model name and class names on the node, translated port labels, the same names in edges and the screen-reader tree | Two Detect blocks are indistinguishable on the canvas, in the Tab order and in edge names | #164 |
| 3 | Editor focus layout, including the 1024–1279 px band where the canvas is only ~335 px wide (worse than tablet) | The core screen is unusable on common laptop widths | #147 comment |
| 4 | Long-running work that is calm for screen readers and clear in words: throttled announcements, a stop dialog that does not use "Cancel" twice, no stale headings or toasts | Status region speaks on every item; "Cancelar" opens a dialog whose dismiss button is also "Cancelar" | #166, #149 |
| 5 | Speed for the expert: a real project switcher with recents and a keyboard shortcut; inline path check and recent folders on import | Switching projects is a trip through the home page; the import path is checked only on the third step | #168, #167 |

## 3. Task walkthroughs

Steps = clicks or key presses that change something (typing a value counts as one). Measured on the real app.

| Persona | Task | Steps | Outcome and blockers |
|---|---|---|---|
| Newcomer | Create a project (wizard, Detect template, 2 classes) | 8 clicks + 3 typed values | Done. A transient line "The project … was already created; only the classes remain to be saved" flashes during a normal create and reads like an error. The template choice is kept only in browser storage; the project has no workflow |
| Newcomer | Import a folder of images | 6 clicks + 1 typed path | Done, but the absolute path must be typed by hand and is checked only on the Confirm step; "Import" button is below the fold at 1211 × 908; the done state keeps the heading "Importing" |
| Newcomer | Build Detect → Crop → … | — | **Blocked**: "This project has no workflow yet. Creating its first version in the editor is not available yet." No action offered |
| Newcomer | Test on a sample | — | **Blocked** (no workflow; and the primary "Run test" only shows "This arrives in a later phase") |
| Newcomer | Run a prediction, read results, export | — | **Blocked** (needs a saved version) |
| Newcomer | Cancel and resume | — | Not reachable |
| Expert | Open the seeded project's editor and check both Detect models | 2 clicks to open, then 1 selection per block (6 clicks with zoom) | Done slowly. At 1211 px the canvas is ~335 px, fit lands at 25 %; the node shows class **ids**, not the model; the two Detect blocks have the same name everywhere; list view helps but shows raw port ids ("image goes to Detect › image") |
| Expert | Add a block after Detect | 2 clicks | Done, good: palette click inserts after the selected block and connects it; undo works |
| Expert | Test on a sample | 2 clicks | **Blocked** (toast "arrives in a later phase") |
| Expert | Run a prediction on a task | 3 actions | Done. The form remembers the last task; the hint line appears above "Predict" after choosing a task and pushes the button down |
| Expert | Read results | 1 click per image | **Partly blocked**: per-class totals in the header are useful; the viewer says "arrives in a later step"; thumbnails have no boxes |
| Expert | Export the run | — | **Blocked in the UI**: Deploy › Export is a placeholder and the run page has no export menu, although `export.csv` / `export.jsonl` exist |
| Expert | Cancel and resume the run | 3 clicks | Done, works well (results kept, resumes at the next image). Copy issues: "Cancel" opens a dialog with "Cancel" + "Stop prediction"; "The 0 images already done are kept"; the count in the dialog freezes while the run continues |
| Expert | Switch to another project and back to the same screen | 2–3 clicks each way | Done slowly: the switcher is a link to the home page and the other project opens on Overview, not on the same stage |

## 4. Accessibility findings

| # | Finding | WCAG 2.2 | Sev | Status |
|---|---|---|---|---|
| X1 | Two blocks of the same type have identical accessible names ("Detect", "Detect"); edges read "Input › image to Detect › image" twice; no default numbering | 1.3.1, 2.4.6 | H | New (#164) |
| X2 | Port identifiers are shown and announced raw in pt ("image vai para Detectar › image", "when (opcional)"); theme radios are named "Sistema (system)", "Claro (light)"; a "Diagram: React Flow (MIT)" text sits inside the app menu | 3.1.2, 2.4.6 | M | New (#164, #165) |
| X3 | The run page status region (`role=status`, polite) changes on every finished image and lags the progress bar (said 16 of 24 while the bar said 21); a screen reader hears a stream of counts | 4.1.3 (advisory) | M | New (#166) |
| X4 | Editor toolbar: by spec a roving toolbar, but its first stop is the native version `<select>`; arrow keys both change a select and move in a toolbar, and "Save version" is never a Tab stop (Ctrl+S exists but is not shown on the button) | 2.1.1 passes; 3.2.2 risk if a version change applies on input; 2.4.3 | M | New (#165) |
| X5 | Editor headings jump from h1 "Workflow" to h3 palette groups; the palette title "Blocks" and the inspector have no heading; zoom percent is exposed as `role=note` | 1.3.1 (advisory), 2.4.6 | L | New (#165) |
| X6 | `--text-muted` on `--bg-canvas` light 4.47:1 (hints, counts) | 1.4.3 | H | Same as first audit C1 |
| X7 | `--text-muted` on `--bg-hover` light 4.19:1 (palette help line on a hovered row); `--success` on `--success-soft` light 4.52:1, at the edge | 1.4.3 | M | New pair (comment on #150) |
| X8 | Toasts stay after navigation ("This arrives in a later phase" from the test tab was still shown on Predict); Import done keeps the heading "Importing"; Activity sections show "(0)" while loading | 4.1.3, 2.4.6, 1.3.1 | L | New (#166) |
| X9 | At 320 px the jobs table scrolls inside its box (allowed for data tables) and the Data tab strip is clipped without a scroll cue | 1.4.10 | L | Partly in first audit D5 |
| — | Pass: skip link first, landmarks (banner, project nav, main, palette nav, canvas `application`, inspector `aside`, notifications region), page titles per route, `lang` follows the language, focus ring visible on all 40 stops walked, dialogs are modal with a name and focus on Close, reduced-motion rules present (5 media queries), 375 px reflows without page scroll | 2.4.1, 1.3.1, 2.4.2, 3.1.1, 2.4.7, 2.3.3 | — | Keep |

Contrast pairs computed from the tokens (light / dark): text 16.45 / 17.92, text-2 6.73 / 11.63, accent on
surface 6.78 / 7.86, on-accent 6.78 / 8.57, border-control 4.87 / 3.68, port colours 5.47–7.33 / 6.59–10.68.

## 5. Agreement with the first audit

"Not re-verified" means we did not reproduce it but have no reason to doubt it.

| ID | Verdict | Reason |
|---|---|---|
| E1 | Agree, and worse | At 1211 px the canvas is ~335 px and fit is 25 %; the 1024–1279 band needs its own rule (comment on #147) |
| E2 | Agree | Reproduced: `classes: 9377…, 9154…` on both Detect blocks |
| E3 | Agree | |
| E4 | Agree | Zoom shows twice and the floating control covers the lower part of a small canvas |
| I1 | Agree | |
| I2 | Partly | A slider alone is imprecise for keyboard and screen-reader users; keep the number as the primary control and make a slider optional |
| I3, I4 | Agree | |
| N1 | Agree | Reproduced; also the template choice is stored only in browser storage, so a second browser loses it |
| N2 | Agree | Plus the transient "already created" line during a normal create |
| S1, S2, S3 | Agree | Lower priority than closing the loop (top change 1) |
| T1 | Agree | |
| T4 | Agree | |
| H1, H2 | Agree | |
| H3 | Partly | Hiding sort under ~6 projects hides a control experts look for; a compact "Sort" menu at every size is simpler and consistent |
| L2 | Agree | |
| K1 | Agree | |
| K3 | Not re-verified | The row action "Archive" looked like a plain text button in our run |
| D1, D2, D3, D4, D5, D6, D7 | Agree | Also frame names are cut at the end so every tile reads "clip_frame_000000…" (comment on #154) |
| L3, L4 | Agree | |
| S1 (import) | Agree | |
| P1, P2 | Agree | |
| P3 | Not re-verified | |
| P4 | Agree | |
| P5 | Partly | A new tab keeps the run form for experts; keep it but say "opens in a new tab" in the name, or open in the same tab and rely on Back (URL state works) |
| P6 | Agree | |
| T1 (predict) | Agree | |
| A1, A2, A3 | Agree | Reproduced in pt; also counts read "(0)" during loading |
| A4 | Agree | |
| G1, G2 | Agree | Reproduced; Project settings also shows a dead "Save" and gives no way to fix a class typo after the wizard (comment on #148) |
| G3, G4 | Agree (G4 not re-verified) | |
| T2 | Not re-verified | Our model showed "422 bytes" in pt, correct plural |
| T3 | Agree | Reproduced: "Nenhuma task ainda" on Data, "Escolha uma tarefa" on Predict |
| N3 | Not re-verified | |
| C1 | Agree | Same value measured |
| C2 | Partly | WCAG 1.4.11 needs 3:1 only for boundaries that identify a control; inputs use `--border-control` (4.87 / 3.68) and pass. Cards are not controls, so this is polish, not a failure |
| C3 | Agree | The run grid already uses an accent outline for the current tile; reuse it |
| C4 | Not re-verified | |
| §4 keyboard "no blocking issue" | Partly | No blocker, but identical names (X1) and the toolbar/select conflict (X4) will hurt screen-reader users |

## 6. New findings

Severity: **H** blocks a task, misleads, or fails AA; **M** slows or confuses; **L** polish.

| ID | Sev | Finding and evidence | Proposal | Issue |
|---|---|---|---|---|
| F1 | H | Identical blocks cannot be told apart: two Detect blocks share name, accessible name and edge names; the node shows neither the model nor class names | Default unique names ("Detect 2"), model name and "2 classes" on the node, names reused in edges, list view and live announcements | #164 |
| F2 | M | Port ids are raw in pt (`image`, `detections`, `tiles`, `crops`, `when`) on nodes, list view and edge names | Translate port labels (keep `crop`/`tiles` only where the glossary says so); "when" → "only when" / "só quando" | #164 |
| F3 | M | Version `<select>` is the first item of the roving toolbar; Save is not a Tab stop and its button does not show Ctrl+S | Move the version select out of the toolbar; show the shortcut in the Save tooltip and name | #165 |
| F4 | L | Editor heading outline skips h2; palette and inspector have no heading; zoom percent is a `note` | h2 for "Blocks" and "Block settings"; output element for zoom | #165 |
| F5 | L | Mixed-language accessible names ("Sistema (system)"); library attribution inside the app menu | Names in the UI language only; move attribution to About | #165 |
| F6 | M | Run status region announces every item and lags the bar | Announce at start, every 25 %, on stop/finish and on failure only; keep the visible count live | #166 |
| F7 | M | Stop dialog: trigger "Cancel" and dismiss "Cancel"; "The 0 images…"; frozen count | Trigger "Stop…"; dismiss "Keep running"; ICU zero case; live count in the dialog | #166 |
| F8 | L | Toasts survive navigation; Import done keeps "Importing"; Activity counts "(0)" while loading | Clear route-scoped toasts; heading follows the state; skeleton instead of "(0)" | #166 |
| F9 | M | Import checks the path only on the Confirm step; no recent folders; no hint about allowed formats before Continue | Check on Continue with the error at the field; remember the last 5 folders per machine; list formats under the field | #167 |
| F10 | M | Project switcher is a link to the home page; switching lands on Overview | Switcher menu with search and recents, `Ctrl+K`-style shortcut, keep the current stage when switching | #168 |
| F11 | M | Overview "Next step" button does not say what the step is | Button names the step ("Import images and videos") | comment #148 |
| F12 | L | Item names truncated at the end so frames look identical; "Frame · frame 0" repeats | Middle truncation; one "frame 0" line | comment #154 |

## 7. Suggested next step

The project lead and a human designer review sections 2, 3 and 6 against the first audit's top five, and
agree one sequence. Our proposal: (1) the core-loop pieces already specified (#66, Predict F4/F5, #64),
(2) #164 and #147, (3) #166 and #149, then the design-system issues #152, #153, #156.

## 8. Issues filed and comments

| Issue | Title | Severity |
|---|---|---|
| #164 | Identical blocks cannot be told apart; raw port ids in pt | High |
| #165 | Editor toolbar, heading outline and mixed-language accessible names | Medium |
| #166 | Calm progress announcements, clear stop dialog, no stale state | Medium |
| #167 | Check the import path at the field and remember recent folders | Medium |
| #168 | A real project switcher with recents that keeps the current stage | Medium |

Comments added where this review adds to or partly disagrees with the first audit: #147 (1024–1279 px band),
#148 (Settings dead Save, Overview next-step label), #150 (two more contrast pairs; border framing),
#151 (template kept only in browser storage), #154 (truncated frame names), #155 (ship the export menu
before the viewer), #158 (sort menu instead of hiding sort), #159 (number first, slider optional).
