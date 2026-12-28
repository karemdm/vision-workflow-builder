# Screen spec — Annotate block screen (the annotator)

Status: **draft for review** (issue #173; design check S1 D3 on 2026-12-28, §13). Prepared with AI assistance; every
decision here needs review before it becomes binding. It refines
[10-project-pipeline.md](../10-project-pipeline.md) §2.4 (annotations and provenance), §3.10 (Annotate),
§5.3 (human blocks) and §7 (shared rules, responsive). Decisions 6, 14 and 16 of §0 are binding: annotation **like in CL** (boxes,
polygons, masks, SAM click-to-segment, suggestions accepted / corrected / rejected, label provenance).

The header, block switcher, **Parameters** and **Runs and files** tabs are the block screen frame of
[stage-data.md](stage-data.md) §3. Source abbreviations (**CL**, `CL:JS/`, **AL**, `AL:JS/`) as defined
there; `BOX/` = `CL:JS/components/boxes/`.

Routes ([12](../12-ui-conventions.md) §5): `/p/:pid/blocks/:bid/jobs` (the job list, the default tab) and
`/p/:pid/blocks/:bid/annotate?job=&item=&filter=&order=&tool=` (the annotator); frame tabs `parameters` and
`files`. Registry: work tabs `jobs` and `annotate`, `defaultView` `jobs`, human block (Mark done in place of
Run block), measure-set chip in the frame slot, compact header on `annotate`.

## 0. Consolidation (2026-12-26)

After three rounds of panel review the pipeline spec was consolidated ([10](../10-project-pipeline.md) §0 decisions 22–29, [11](../11-delivery-plan.md), [12](../12-ui-conventions.md)). Where this spec disagrees with the points below, the points below win; the main contradictions are also fixed in place.

- **Measure set, blind rule** ([10](../10-project-pipeline.md) §2.9): measure images carry a "Measure" chip, get
  no suggestions and no batch accept; a card "Label the measure set first: 40 of 248 done" and a queue filter
  "Measure set". The elements are drawn in §4.2 and the copy keys are in §8.
- **Queue order:** default **Random** (seeded); also Import order and **Most useful first** (the active-learning
  pick, a button, decision 25). A **labeling target** ("Label 200 images") shows progress.
- **SAM in detection projects** gives a box: click → SAM contour → a box to adjust (decision 29).
- Version 1 is **single-user** (decision 26): no review role, no assignee, no job stage moves; a job has
  **Mark job done** and **Reopen job**.
- **Done stays done:** after Mark done, Run pipeline does not reopen the block; new labels mark the downstream
  as **Needs a run**; **Reopen** is explicit (10 §5.3).
- **Negatives:** "Reviewed, no objects" is CL's `complete` / `absent` mark (10 §2.4).
- Suggestions come from a linked `model` (current version of a Train block, or a project model) or from a Predict
  block in pre-annotate mode (10 §3.11).
- **For prediction only** (decision 31, `items.predict_only`, #312): those images never enter the queue, the
  filters, the counts, job progress or pre-annotation; a job holding only such images is not listed.
- **Annotation types** are chosen at the first opening (13 §5.4: the S1 project stores `annotation_types = []`);
  §5 "No annotation type yet".
- **No measure set yet** at the first opening: a card links to the Data panel to draw it before labeling
  (10 §2.9); §5.

## 1. What exists today

Nothing: no annotations, regions, labels or suggestions tables, no annotator, no SAM service. The old
"Label" placeholder page is retired (pipeline §8). Jobs exist (`tasks/jobs.py`) and are reused; in version 1 they have no stage moves and no assignee
(decision 26). Item images and
thumbnails are served (B5). This is the largest new frontend piece (pipeline §3.10: L). It ships in slice S2 (see Delivery).

## 2. Goals and personas

**Goal:** draw and fix labels fast, accept or reject model suggestions with honest levels, and always know
how each label was set, with CL's annotator layout, keys and rules, organised by job.

| Persona | Need | Answer |
|---|---|---|
| Annotator | Draw boxes and polygons all day without the mouse dance | CL tool rail and keys, autosave, the class list with digits, next image after labeling |
| Segmentation annotator | Masks without tracing every edge | SAM click-to-segment with three candidates, brush and eraser, box-to-mask |
| Same person, checking | Check a job and close it | Job header with **Mark job done** and **Reopen job**, filters "Suggestions to answer" and "Geometry issues" |
| ML engineer | Use the model to go faster without polluting training | Suggestions dashed, never labels; batch accept with a sample and an error bound; provenance on every label |
| Keyboard and screen-reader user | Same power | Every pointer action has a key path (WCAG 2.5.7), shape descriptions, live announcements |

## 3. Patterns mirrored

CL is mirrored almost as is; the table lists what we take and every deviation.

| Source | What we take | Deviation and why |
|---|---|---|
| CL workspace (`docs/UX.md` §4.1 "Workspace layout", "Tool rail", "Right panel", "Queue", "Bottom bar"; `CL:JS/components/label/label-canvas.js`, `label-queue.js`, `label-tools.js`) | Header strip with progress, filter row, queue left, tool rail (`--control-h` wide, `--touch` hit on coarse pointers, 12 §3), strip over the image and bottom bar at `--bar-h`, right panel tabs Classes / Shapes / Info (+ Model) | Queue is scoped to a **job** (header job select), since jobs organise annotation here (pipeline §2.3) |
| CL box editor (`BOX/box-editor*.js`, `box-geometry.js`) | Drag or two clicks, 8 handles 12 px with 24 px hit (44 touch), min 6 px, flip past the side, chip with digit / name / source icon, O cycles fill | Drawn with Konva (D3) instead of DOM boxes; same look and hit sizes |
| CL polygons and masks (`components/shapes/*`, `BOX/box-paint.js`, `mask-brush.js`) | Polygon with holes (`M`), snap, `,` `.` vertex walk; brush `R`, eraser `E`, `[` `]` size, Shift+F fill holes, save 800 ms as 1-bit PNG | — |
| CL SAM (`BOX/box-hooks.js`, `ml/segmentation/sam.py`, `sam_cache.py`, `ml/components/sam21.json`) | Positive / negative clicks, drag = box prompt, Small / Medium / Large candidates, "Best guess" only with predicted IoU, Enter keeps, Esc discards, next image pre-encoded; SAM 2.1 Hiera-T on CPU, Hiera-S on GPU; MobileSAM and SAM-HQ as choices with licence chips; consent "Download and segment" | Resident SAM service on our queue (S2, see Delivery) |
| CL suggestions (`docs/UX.md` §4.3, §4.4; `labeling/classes/review.py`, `BOX/box-threshold.js`, `box-answers.js`, `box-review*.js`) | Levels Likely / Uncertain / Don't know as icon + word, never a number; dashed neutral outline; 20-step slider "Few and sure ↔ Many and risky"; A/Enter accept, E correct, X reject; toasts with Undo | Suggestions come from the Annotate block's optional `model` input (pipeline §3.10) or a Predict block in pre-annotate mode |
| CL batch accept (`BOX/box-batch.js`, `labeling/boxes/accept.py`, `batch.py`) | "Accept the Likely…" with a sample of 30 (10–300), Right / Wrong, bound "up to about 1 in {k} may still be wrong", "Also use as examples" off, Undo | — |
| AL bulk by score (`annotations/bulk.py`, `AL:JS/annotator/review_view.js`, `pages/annotator_review.js`) | "Accept all above {score} ({n})" / "Reject under {score} ({n})" with dry-run counts and one safety copy | Only for suggestions that carry scores and no calibrated level (traditional models), Q1 |
| CL provenance (`labeling/classes/constants.py`) | Sources human, corrected, confirmed, accepted_batch; solid vs dashed; Info tab history | Stored in the `labels` table (D2), same fields |
| CL geometry checks (`labeling/checks/issues.py`, `geometry-strip.js`, `BOX/box-error-layer.js`) | Quiet strip "Bolt: very small, 0.02 % of the image (limit 0.05 %).", **Fix**, **Dismiss this**, never blocks saving | CL says "Ignore this"; 12 §1.4 keeps Ignore for images, so a warning is dismissed |
| CL save and conflict (`BOX/box-session.js`, `components/conflict-dialog.js`) | Autosave 300 ms (masks 800 ms), rev on every write, 409 dialog "This image was labeled somewhere else", history 100 per image | — |
| CL keys (`BOX/box-shortcuts.js`, `CL:JS/shell/key-catalog.js`) | Full key map by `event.code`, `?` help grouped | Remapping later (Q5) |
| AL job list (`AL:JS/images/tasks_list.js`, `annot_tab.*`) | "Next to annotate: {where}", "Left to annotate" filter, Continue | Adds **Mark job done** / **Reopen job** (single user, decision 26) |

## 4. Layout

Tabs: **Jobs** (default) · **Annotator**, then the frame tabs **Parameters** · **Runs and files** (12 §1.7).

### 4.1 Jobs tab

```
│ [Left to annotate ▾]                                     Next to annotate: Job 3 of Site A [Continue] │
│ Job              Task          Images  Progress           State        Suggestions  Actions                │
│ Job 1 (1–50)     Site A March   50     ✓ Done             Done         0            Open  ⋯                │
│ Job 2 (51–100)   Site A March   50     ▓▓▓░░ 21 of 50     In progress  34 to answer Annotate ⋯            │
```

Row ⋯: **Mark job done** (when every image is complete), **Reopen job** (on a done job). There is no
assignee column and no stage move (decision 26). The card "Label the measure set first: 40 of 248 done"
(10 §3.10) sits above the table too, with **Show them** opening the annotator on the filter Measure set. Job
progress counts only the images this block receives (images for prediction only are left out).

### 4.2 Annotator, desktop (≥ 1100 px)

```
┌ frame header (compact: the frame folds into one 40 px row on this tab, as editor E1) ──────────────────────┐
│ Job 2 of Site A ▾ · 22 of 50 labeled ▓▓░░ (by class)   Target: 22 of 200   Saved ✓      [Mark job done] ?   │
│ Label the measure set first: 40 of 248 done [Show them]   (card, until the measure set is labeled)         │
│ [To label 28 | Suggestions to answer 34 | Labeled 22 | Measure set 40]  Order [Random ▾]  Levels [All|Likely|Uncertain|Don't know] │
│ ☐ Geometry issues (2)                                                                                     │
├────────┬──┬──────────────────────────────────────────────────────────────────┬──────────────────────────┤
│ queue  │V │ strip 36 px: In progress · 3 boxes · [Crack ▾] selected          │ Classes │ Shapes │ Info  │
│ 240 px │B │ ┌──────────────────────────────────────────────────────────────┐ │ [Search classes…]      │
│ thumbs │P │ │                                                              │ │ 1 ■ Crack      12  ✓   │
│ with   │R │ │       image; labels solid; suggestions dashed with level     │ │ 2 ■ Hail        4      │
│ state  │E │ │       chip under the name, never over the image              │ │ 3 ■ Snow        0      │
│ marks  │S │ │                                                              │ │ ☑ Go to the next image │
│        │✥ │ └──────────────────────────────────────────────────────────────┘ │   after labeling       │
│        │  │ answer bar: Suggestion: Crack · Likely  [Accept A] [Correct E] [Reject X] │                 │
│        │  │ geometry strip: ⚠ Bolt: very small, 0.02 % (limit 0.05 %). 1 of 2 › [Fix] [Dismiss this] │  │
├────────┴──┴──────────────────────────────────────────────────────────────────┴──────────────────────────┤
│ |< < [3 / 50] > >|  − 100 % +  Fit  ⛶  Fill O  ↶ ↷  Delete  Copy previous ▾  ⋯        [Mark complete] │
```

- **Header** (compact, one `--bar-h` row on this tab): back link, switcher, state chip, measure-set chip, the
  job select with progress, target and save state; the block's **Mark done** stays the one primary in the frame's
  run slot and **Mark job done** is a secondary button beside the job select (§12 Q7). The slice 1 frame has no
  compact mode yet; slice 2 adds it.
- **Canvas** takes the remaining width (≥ 60 % at 1280 px), min image height 60 % of the window (52 % for
  polygon / mask), never under 320 px; the page scrolls rather than squeezing the picture (CL).
- **Measure set.** A measure image shows a **Measure** chip in the queue and over the strip, gets no
  suggestions and no batch accept (the blind rule, [10](../10-project-pipeline.md) §2.9). The card
  "Label the measure set first: 40 of 248 done" has **Show them**, which sets the queue filter **Measure set**.
- **Order** menu: **Random** (default, seeded), **Import order**, **Most useful first** (the active-learning
  pick, a button that runs the pick action, decision 25; it never picks measure images, 10 §2.12). The **labeling target** ("Label 200 images" in
  Parameters) shows progress in the header; it is a goal, never a gate.
- **Tool rail** by annotation type: detection Select (V), Box (B), Click-to-segment (S, SAM, outputs a box
  to adjust), Pan (Space); segmentation Select (V),
  Polygon (P), Brush (R), Eraser (E), Click-to-segment (S), Pan. Option strip under the header for the active
  tool (polygon: New shape / Cut a hole, Snap to edges; brush: size 1–300 px, Smooth strokes 0–10 default 3;
  SAM: Points | Box, Network, Accept, Discard; in a detection project the accepted contour becomes its
  bounding box, decision 29).
- **Right panel** 280 px, splitter 240–520 px remembered. Classes: digits 1–9, search, image count; Shapes:
  rows eye / swatch / class / source icon / ⋯, "#2 · 142 × 96 px", suggestions below with dashed swatch and
  level word, Occluded / Truncated / Difficult; Info: file, size, label history (who, how, when), rejected
  suggestions with Forget, Flag with note.
- **Classification projects**: the canvas shows one image, the answer is the class (digit), and the queue
  can switch to a grid for batch labeling (CL `batch-label.js`).

### 4.3 Tablet and phone

- 768–1099 px: queue becomes a filmstrip under the canvas; right panel collapses to a drawer; touch: two
  fingers pan and zoom, never draw; handles 44 px; the answer bar stays under the image.
- Phone (≤ 639 px): **no drawing** (pipeline §7, responsive bullet, Q2). The Jobs tab works; the Annotator opens a viewer with
  labels and suggestions and the answer bar (Accept / Other class / Reject) for classification and for
  suggestions only; "Draw on a larger screen" notice.

## 5. States

| State | What shows |
|---|---|
| No input items | "No items reach this block. Link it to Import or another block on the canvas." + Open on canvas |
| Loading image | Quiet placeholder "Loading…", never "No image in this list" (CL) |
| Empty filter | "Nothing to label right now" / "Everything is labeled" + "Import more images or open Suggestions to answer." / "No suggestions to answer" |
| No annotation type yet | First opening (13 §5.4): "What will you draw?" with radio cards Boxes (detection), Polygons and masks (segmentation), One class per image (classification); saved to the project (also in Project settings); the tool rail follows it |
| No measure set yet | Card on the Jobs tab and the annotator, until a set exists or the card is closed: "Set aside images to measure before you label, so the measure stays fair." + **Set aside images** (opens the Data measure-set panel) + **Not now** (remembered for this block; drawing later records "not blind") |
| No shapes yet | Once, in the Shapes tab: "No boxes yet. Draw one (B)." |
| SAM preparing | Pill "Computing the image (first time, about {s} s)" + Cancel; markers hollow until ready; "Next image ready" |
| SAM missing | "{name} is not installed." / consent dialog with size and licence; errors "Could not make a mask from these clicks." + "use the polygon or the brush" |
| Saving | Indicator "Saving…", "Saved", "Not saved yet", "The label was not saved. {reason}" + Retry |
| Conflict (409) | Dialog without Close: "This image was labeled somewhere else" / "Keep {theirs}" (first) / "Use mine: {mine}" |
| Read-only | Job marked done: "This job is done. Reopen it to change it." + **Reopen job** |
| Waiting for you | Frame chip "Waiting for you · {n} images left" (`waiting_user`); the block is done on **Mark done** or when every job is done (param) |

## 6. Interactions

1. **Draw a box**: B, drag or click-click; the class is the current one; digits change the selected box's
   class. Esc cancels drawing, then deselects, then returns to Select.
2. **Polygon**: click vertices, close on the first vertex / Enter / double-click; fewer than 3 refused
   ("A polygon needs 3 points."); M toggles Cut a hole.
3. **Click-to-segment**: S, click = positive, right click or Alt+click = negative, drag = box prompt; `,`
   `.` walk candidates; Enter keeps (one object per part), Esc discards; mask > 80 % of the image suggests a
   negative click.
4. **Answer a suggestion**: A or Enter accept (`confirmed`), E or another digit correct (`corrected`), X
   reject (remembers "not this class here"). Toast "Accepted: Crack." + Undo (U or Ctrl+Z, 5 s). After the
   last one: "Every suggested box of this image is answered. Draw any box still missing, then Mark complete
   (Ctrl+Enter)." Mark complete is blocked while suggestions wait.
5. **Batch**: "Accept the Likely…" (sample, Right / Wrong, bound sentence, "Accept as they are") written as
   `accepted_batch`, reviewed but not examples unless "Also use as examples". Shift+A accepts the Likely of
   this image after a one-line confirm. Bulk by score (AL) when suggestions carry scores (Q1).
6. **Mark complete** (Ctrl+Enter): image states To label / In progress / Complete / No object (CL); only
   Complete and No object teach background.
7. **Job flow**: **Mark job done** when every image is complete (the key `jobs.done`); **Reopen job** brings
   it back. There are no stage moves. The output fingerprint changes on every saved label, so downstream
   blocks show **Needs a run** (pipeline §5.2).
8. **Geometry**: Fix selects the object; Dismiss this hides that issue for that object (Undo).

## 7. Keyboard and screen reader

Keys by physical key (`event.code`, so ABNT2 works), never in text fields or dialogs, listed under `?`
(groups as CL `key-catalog.js`):

| Group | Keys |
|---|---|
| Images | ← → previous / next, Home / End, Ctrl+Enter Mark complete, Shift+D copy previous, Shift+S choose what to copy, Shift+M flag |
| Classes | 1–9 set class, Shift+1–9 recent, / search, N "not here" |
| Tools | V, B, P, R, E, S (SAM, also in detection projects), Space (hold) pan, M hole, `,` `.` vertices or candidates, `[` `]` brush size or slider step, Shift+F fill holes |
| Shapes | Delete, Ctrl+A, Tab / Shift+Tab walk (not a trap), arrows move 1 px (Shift 10), Ctrl+arrows resize, Enter adds a centre box / closes / accepts, Shift+1/2/3 flags |
| Suggestions | A / Enter accept, E correct, X reject, Shift+A accept Likely, U undo answer |
| View | + − zoom, 0 fit, F full screen, O fill, H hide all (hold to peek), Ctrl+Z / Ctrl+Shift+Z |

- Canvas is focusable with a key line; each shape has a description: "Suggestion, Crack, Likely, box 2 of
  5, 142 by 96 pixels. Not a label yet." / "Label by a person: Crack, box 1 of 5".
- Live region (polite): "Suggestions to answer: 33", "Accepted: Crack.", "Point 2 of 5: drag it or use the
  arrows". Drag alternatives (2.5.7): click-click, arrows, Enter adds.
- Reduced motion: no zoom animation; 320 px reflow applies to the Jobs tab.

## 8. Copy (en / pt)

Keys under `annotate.*` (in the global `en.json` / `pt.json` until a second block has its own strings, then
`frontend/src/blocks/annotate/i18n/{en,pt}.json`, 12 §4), copied from CL
`ui.boxes.*`, `ui.boxreview.*`, `ui.boxbatch.*`, `ui.shapes.*`, `ui.brush.*`, `ui.sam.*` where they fit
(UTF-8 from the CL JSON). pt keeps job, batch, SAM, Hiera; the measure set is "conjunto de medida" (12 §1.1).

| Key | en | pt |
|---|---|---|
| `tabs.jobs` | Jobs | Jobs |
| `tabs.annotator` | Annotator | Anotador |
| `jobs.next` | Next to annotate: {where} | Próximo a anotar: {where} |
| `jobs.continue` | Continue | Continuar |
| `jobs.done` | Mark job done | Marcar job como concluído |
| `jobs.reopen` | Reopen job | Reabrir job |
| `chip.measure` | Measure | Medida |
| `measure.card` | Label the measure set first: {done} of {total} done | Rotule primeiro o conjunto de medida: {done} de {total} feitas |
| `measure.show` | Show them | Mostrar |
| `filter.measureSet` | Measure set {count} | Conjunto de medida {count} |
| `measure.none` | Set aside images to measure before you label, so the measure stays fair. | Separe imagens para medir antes de rotular, para a medida ficar justa. |
| `measure.setAside` | Set aside images | Separar imagens |
| `measure.notNow` | Not now | Agora não |
| `types.title` | What will you draw? | O que você vai desenhar? |
| `types.detection` | Boxes | Caixas |
| `types.segmentation` | Polygons and masks | Polígonos e máscaras |
| `types.classification` | One class per image | Uma classe por imagem |
| `order.label` | Order | Ordem |
| `order.random` | Random | Aleatória |
| `order.import` | Import order | Ordem de importação |
| `order.useful` | Most useful first | Mais úteis primeiro |
| `target.progress` | Label {target} images: {done} of {target} | Rotule {target} imagens: {done} de {target} |
| `filter.toLabel` | To label {count} | Para rotular {count} |
| `filter.toAnswer` | Suggestions to answer {count} | Sugestões para responder {count} |
| `filter.noneToAnswer` | No suggestions to answer | Nenhuma sugestão para responder |
| `filter.labeled` | Labeled {count} | Rotuladas {count} |
| `level.likely` | Likely | Provável |
| `level.uncertain` | Uncertain | Incerta |
| `level.dontKnow` | Don't know | Não sei |
| `level.likelyHelp` | Close to your examples; not a probability. | Perto dos seus exemplos; não é uma probabilidade. |
| `slider.few` | Few and sure | Poucas e seguras |
| `slider.many` | Many and risky | Muitas e arriscadas |
| `answer.accept` | Accept | Aceitar |
| `answer.correct` | Correct | Corrigir |
| `answer.reject` | Reject | Rejeitar |
| `answer.hint` | Enter or A accept, E correct, X reject, Tab next | Enter ou A aceita, E corrige, X rejeita, Tab próxima |
| `toast.accepted` | Accepted: {name}. | Aceita: {name}. |
| `toast.corrected` | Corrected to {name}. | Corrigida para {name}. |
| `toast.rejected` | Rejected the suggestion. | Sugestão rejeitada. |
| `batch.open` | Accept the Likely… | Aceitar as Prováveis… |
| `batch.asIs` | Accept as they are | Aceitar como estão |
| `batch.examples` | Also use as examples | Usar também como exemplos |
| `batch.bound` | {right} of {n} right: up to about 1 in {k} may still be wrong. | {right} de {n} certas: até cerca de 1 em {k} ainda pode estar errada. |
| `bulk.acceptAbove` | Accept all above {score} ({count}) | Aceitar todas acima de {score} ({count}) |
| `bulk.rejectUnder` | Reject under {score} ({count}) | Rejeitar abaixo de {score} ({count}) |
| `tool.box` | Box | Caixa |
| `tool.polygon` | Polygon | Polígono |
| `tool.brush` | Brush | Pincel |
| `tool.eraser` | Eraser | Borracha |
| `tool.sam` | Click to segment (S) | Clicar para segmentar (S) |
| `sam.boxOut` | In a detection project the contour becomes a box. | Em um projeto de detecção, o contorno vira uma caixa. |
| `poly.newShape` / `poly.hole` | New shape / Cut a hole | Nova forma / Recortar buraco |
| `poly.min` | A polygon needs 3 points. | Um polígono precisa de 3 pontos. |
| `sam.candidates` | Small / Medium / Large | Pequena / Média / Grande |
| `sam.best` | Best guess | Melhor palpite |
| `sam.preparing` | Computing the image (first time, about {seconds} s) | Calculando a imagem (primeira vez, cerca de {seconds} s) |
| `sam.consent` | Download and segment | Baixar e segmentar |
| `source.human` | Labeled by a person | Rotulada por uma pessoa |
| `source.accepted_batch` | Batch: accepted without review, does not teach | Batch: aceita sem revisão, não ensina |
| `save.saving` / `save.saved` | Saving… / Saved | Salvando… / Salvo |
| `conflict.title` | This image was labeled somewhere else | Esta imagem foi rotulada em outro lugar |
| `conflict.hint` | Nothing was overwritten. Closing this window keeps the label that is there now. | Nada foi sobrescrito. Fechar esta janela mantém o rótulo que está lá agora. |
| `complete` | Mark complete | Marcar como completa |
| `complete.markDone` / `complete.reopen` | Mark done / Reopen | Marcar como concluído / Reabrir |
| `allAnswered` | Every suggested box of this image is answered. Draw any box still missing, then Mark complete (Ctrl+Enter). | Todas as caixas sugeridas desta imagem foram respondidas. Desenhe as que ainda faltam e depois Marcar como completa (Ctrl+Enter). |
| `geometry.dismiss` | Dismiss this | Dispensar este |
| `readOnly.done` | This job is done. Reopen it to change it. | Este job foi concluído. Reabra-o para mudá-lo. |
| `phone.draw` | Draw on a larger screen. | Desenhe em uma tela maior. |

## 9. Tokens

Canvas `--bg-canvas`; suggestion outline 1.5 px dashed with a new role **`--suggest-line`** (CL) mapped to
`--gray-600` light / `--gray-300` dark (the only new token, needs designer approval); level icons
`--success` (Likely), `--warning` (Uncertain), `--text-2` (Don't know); geometry outline `--warning`;
handles `--gray-0` with `--black` halo; tool rail `--control-h` wide with a `--touch` hit area on coarse
pointers (12 §3), active tool `--accent-soft` + `--border-width-strong` `--accent` bar; strip and bottom bar
`--bar-h`; panels `--bg-surface`, splitter `--border-control`; toasts `--z-toast`. Class colours from
data.

## 10. Delivery

Slice **S2** ([11-delivery-plan.md](../11-delivery-plan.md) §4: annotation tables, Annotate Jobs and annotator,
resident SAM service, suggestions, "Most useful first"); the PR split is planned when S2 starts. Geometry
checks per image (shared with Label check) and the polygon/brush tools may follow inside S2 or later. The
API contract is written per slice, like [13-slice1-contracts.md](../13-slice1-contracts.md); endpoints are
listed in [10-project-pipeline.md](../10-project-pipeline.md) §5 and §6. The 409 code is `label_conflict`
(S2, Annotate only).

## 11. Review checklist

- [ ] Common checks of [12-ui-conventions.md](../12-ui-conventions.md) (words, states, verbs, tokens).
- [ ] Label 20 boxes with keys only (B, digits, arrows, Enter, Ctrl+Enter, →).
- [ ] Two tabs edit one image: the 409 dialog appears; nothing overwritten.
- [ ] SAM on CPU: first image shows the preparing pill; the next is ready; Esc discards.
- [ ] Accept, correct, reject, undo each; Info tab history shows source and time.
- [ ] Batch accept writes `accepted_batch`; a Split downstream (S4) does not count them by default (Q4).
- [ ] Screen reader: shape descriptions, answer announcements, no live-region flood.
- [ ] Tablet: draw with a pen, pan with two fingers; phone: viewer and answers only.

## 12. Open questions

**Answers (2026-12-26).** Working proposals, open to review, unless a decision is named.

- **Q1** **CL levels everywhere**; an uncalibrated model's suggestions are all Uncertain and ranked by the
  20-step slider; bulk by score only in the batch dialog.
- **Q2** **No drawing on phones** in version 1; answering suggestions and classification are allowed.
- **Q3** Settled by decision 26 (single-user): there are no job stages to move; Mark job done is logged.
- **Q4** Batch-accepted labels **do not count** by default (CL), with "Also use as examples" per batch.
- **Q5** **Fixed keys** in version 1 with an off switch; remapping later.

**Design check S1 D3 (2026-12-28).** The fixes are in place above; the recommended answers below are what
the spec now says, open to review.

- **Q6** Open question: the frame shows "{n} items" for every block; the Waiting for you chip needs "{n} images
  left". Recommended: the per-block key-line formatter of [stage-data.md](stage-data.md) §13 Q8, with Annotate's
  key count = images left in its queue.
- **Q7** Open question: with the compact header, where do the block's **Mark done** and the job's **Mark job
  done** go? Recommended: Mark done stays the one primary in the frame's run slot (12 §1.5); Mark job done is a
  secondary button beside the job select, and Mark complete stays in the bottom bar.
- **Q8** Open question: several Annotate blocks can exist; which one opens from Data ("Label the measure set",
  job "Annotate") and from Evaluate's Worst images? Recommended: the first Annotate block in run order whose
  input holds the image (or job); with none, the action is disabled with "No Annotate block uses these items
  yet." and "Add one on the canvas".
- **Q9** Open question: the only new colour role, `--suggest-line`, conflicts with "colours stay the existing
  tokens" (12 §3). Recommended: approve it as an alias of existing grey tokens (`--gray-600` light, `--gray-300`
  dark), so no new colour value is added and CL parity is kept; the designer signs it off.
- **Q10** Open question: what does Annotate do when the first opening finds no measure set? Recommended: a card
  that links to the Data panel (the one place that draws it) with Not now; nothing is drawn from Annotate.

## 13. Design check (S1 D3, 2026-12-28)

Scope: the whole spec, with the blind rule first. Walked against [12](../12-ui-conventions.md), decisions 23,
30 and 31 and the slice 1 code (`BlockFrame`, tabs, canvas, Data page, sidebar), as a newcomer and as an expert.
AI-assisted; human sign-off is the last item.

- [x] Words of 12 §1: "Suggestions to answer" (fixed from "to review"; Review is the block's name), Dismiss for a
      geometry warning (fixed from "Ignore this"), Parameters tab (fixed from "Settings"), pt "conjunto de
      medida" and chip "Medida" (fixed).
- [x] State words from 12 §1.6: Waiting for you, Done, Reopen; Mark done for the human block.
- [x] One primary in the frame (Mark done); Mark job done secondary (Q7).
- [x] Components of 12 §4: `BlockFrame`, `MeasureSetChip`, `ThumbnailGrid` (queue grid), `useUndoToast`.
- [x] Density tokens of 12 §3: tool rail, strip and bottom bar on tokens (fixed from 44 / 36 / 40 px).
- [x] Routes of 12 §5: `/jobs`, `/annotate` with the queue state in the query.
- [x] Decision 23, blind rule: Measure chip, no suggestions, no batch accept, never in Most useful first (added),
      card on both tabs (fixed), no-measure-set card linking to Data (added, Q10).
- [x] Decision 30: the share is set on the Data panel only.
- [x] Decision 31: images for prediction only out of the queue, counts, progress and pre-annotation (added).
- [x] Fits the slice 1 frame: the human-block controls, compact header, chip slot and key line are slice 2 frame
      additions (recorded in [stage-data.md](stage-data.md) §3).
- [x] 13 §5.4: annotation types chosen at the first opening (state added).
- [x] en + pt for every new string.
- [x] Newcomer: first opening asks what to draw and offers the measure set; next image after labeling.
- [x] Expert: full key map, batch accept with a bound, provenance, SAM candidates.
- [ ] Human sign-off by the designer and the UX/UI reviewer.
