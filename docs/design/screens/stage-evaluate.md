# Screen spec — Evaluate block (measure models on the measure set)

Status: **draft for review** (2026-12-26, consolidation after the panel review; design check S1 D3 on
2026-12-28, §9). Prepared with AI assistance; every decision here needs review before it becomes binding. It
refines [10-project-pipeline.md](../10-project-pipeline.md) §2.9 (measure set) and §3.14 (Evaluate). Decision 23
of §0 is binding: every model is measured on the one project measure set. Words, components and density follow
[12-ui-conventions.md](../12-ui-conventions.md). The frame (header, back link, run controls, Parameters and
**Runs and files** tabs) is `stage/BlockFrame.tsx`; "stage" in a path is only the folder name, the screen is a block screen.

Route ([12](../12-ui-conventions.md) §5): `/p/:pid/blocks/:bid/evaluate` (`?versions=m5,m7`, `?class=`,
`?score=`, `?view=worst`; frame tabs `parameters` and `files`). Registry: work tab `evaluate`, `defaultView`
`evaluate`. Slice: S2 (v1, with the per-task slice), S3 (by import batch), S4 (cross-type compare).

Not specified here yet and therefore **later** (after S2, planned with S3): the external frozen `dataset`
input for domain shift ([10](../10-project-pipeline.md) §3.14). v1 measures on the measure set only.

## 1. Goals

| Who | Wants to | Gets |
|---|---|---|
| Newcomer | Know if the model is good enough | One plain sentence per model ("finds about 7 of 10 vehicles; 2 of 10 boxes it draws are wrong"), `n` images and an interval, never a bare mean |
| Expert | Compare two versions or a foundation and a traditional model | Paired verdict (CL `ml/measure/compare.py`), per-class table, per-task table, confusion matrix, AP by object size |
| Annotator | Fix what the model gets wrong | Gallery of the worst measure images opening them in Annotate (blind rule kept: no suggestions) |

## 2. Patterns mirrored

- CL measure screen: plain sentence, `n` and a 95 % group-bootstrap interval, per-class floors with
  "not enough data" (`FLOOR_PER_CLASS` = 10), paired verdict words ("better", "no clear difference",
  "worse"), per-task slices (`by_group.py`).
- activelabel metrics: COCO mAP checked against pycocotools, mask mAP, mIoU, Dice, confusion matrix.

## 3. Layout (desktop ≥ 1024 px)

```text
┌ ‹ Canvas  [Evaluate ▾]  [● Up to date] 248 items   [Measure set v2 · 248 of 248 labeled]   [Measure ▾] ┐
│ Tabs: Evaluate · Parameters · Runs and files                                                        │
├─────────────────────────────────────────────────────────────────────────────────────────────────────┤
│ Versions [m7 current ×] [m5 ×] [+ Add]                          m7 vs m5 · 248 images · 61 groups   │
│ ┌ m7 ───────────────────────────────┐ ┌ m5 ─────────────────────────────┐                          │
│ │ Finds about 7 of 10 vehicles;     │ │ Finds about 6 of 10 vehicles;   │                          │
│ │ 2 of 10 boxes it draws are wrong. │ │ 3 of 10 boxes are wrong.        │                          │
│ │ mAP50 0.71 (0.66–0.75)            │ │ mAP50 0.64 (0.59–0.69)          │                          │
│ │ on 248 images, 61 groups          │ │ on 248 images, 61 groups        │                          │
│ └───────────────────────────────────┘ └─────────────────────────────────┘                          │
│ Verdict: m7 is better than m5 on these images (paired, 61 groups).                                  │
│ Score [0.50] (ThresholdField)                                                                       │
│ Per class  [table: class · n · precision · recall · AP50 · note "not enough data"]   [Chart|Table]  │
│ Per task   [table: task · n · headline metric with interval]                                        │
│ Confusion matrix (table with chart toggle) · AP by object size (small / medium / large)             │
│ Worst images (section, ?view=worst)                                                                 │
└─────────────────────────────────────────────────────────────────────────────────────────────────────┘
```

- **Header** (the slice 1 frame as built): state chip and the block's one key count (`key_count` = measure
  images measured, rendered by the frame), the read-only **measure-set chip** in the frame's chip slot
  (12 §4, `pipeline/MeasureSetChip.tsx`) and the frame's run split button. The run label is the manifest
  `run_label` **Measure** / **Medir** (12 §1.5); "Measure again on measure set v{n}" is not a header button,
  it is the action of the mismatch refusal (§4). "m7 vs m5" and the group count sit in the work area.
- The header shows the active language only (this spec lists the pt string in §6).
- Tablet: cards stack; tables scroll horizontally with a sticky first column. Phone: sentence cards and the
  verdict only, tables behind "Show details".
- **Score** (`common/forms/ThresholdField.tsx`) sets precision and recall at the chosen score; it is view
  state in `?score=` (default: the Parameters value), read-time, never a re-run and never a canvas change.
- **Metrics by annotation type** (10 §3.14): detection: sentence on boxes, mAP50 headline, mAP50-95, AP by
  object size; segmentation: sentence on pixels, mask mAP or mIoU headline, Dice; classification: sentence
  on images, accuracy headline, macro-F1, confusion matrix. Only the rows of the project's type show.
- **Per task** (CL `by_group.py`, S2 as 10 §3.14 and 11 §4): shown only when the measure set spans two or
  more tasks; rows below the floor say "not enough data".

## 4. States

| State | Shows |
|---|---|
| No measure set | The Evaluate tab renders its own card (shared `EmptyState`; the frame's blocked card only covers blocks upstream that never ran): "Set aside images to measure first" + **Open the measure set** (link to `/p/:pid/data/measure-set`). Run is disabled with the reason (`evaluate_no_measure_set`, 13 §7) |
| Measure images not labeled yet | Card "Label the measure set first: {labeled} of {total} labeled" + **Label the measure set** (opens Annotate with the filter Measure set, §5). Only labeled measure images are measured; `n` says how many |
| Measure set below the floor | Results with "not enough data" per class, no verdict |
| Versions on different measure sets | Refusal `measure_set_mismatch`: "m3 was measured on measure set v1; measure it again on measure set v2" with **Measure again on measure set v2** |
| Running | Progress per version; earlier results stay visible, dimmed |
| Stopped | Earlier results stay; no Resume in S2 (§8 Q3), Run measures again from the start |
| Needs a run | The frame's stale banner with its reasons ("New measure images or a new current version") |

## 5. Interactions

- **Add version** opens the model picker ([model-picker.md](model-picker.md)) filtered to this project's
  versions (and imported models). "Every version of Train X" is a link option.
- **Worst images** section (`?view=worst`): paged grid (`ThumbnailGrid`), sorted by per-image loss; click opens the
  image in Annotate with the measure chip and never offers suggestions. Which Annotate block opens follows the
  rule of [stage-annotate.md](stage-annotate.md) §12 Q8; with none, the image opens in the read-only lightbox
  with "No Annotate block uses these images yet." and "Add one on the canvas".
- **Make current** is not here; it stays on the Train Versions tab, which shows this verdict.

## 6. Copy (en / pt)

pt says "conjunto de medida" for the measure set (12 §1.1).

| Key | en | pt |
|---|---|---|
| `evaluate.title` | Evaluate | Avaliar |
| `evaluate.run` (manifest `run_label`) | Measure | Medir |
| `evaluate.again` | Measure again on measure set v{n} | Medir de novo no conjunto de medida v{n} |
| `evaluate.mismatch` | {version} was measured on measure set v{old}; measure it again on measure set v{n}. | {version} foi medido no conjunto de medida v{old}; meça de novo no conjunto de medida v{n}. |
| `evaluate.interval` | {value} ({low}–{high}) on {n} images, {groups} groups | {value} ({low}–{high}) em {n} imagens, {groups} grupos |
| `evaluate.noMeasureSet` | Set aside images to measure first | Separe imagens para medir primeiro |
| `evaluate.openMeasureSet` | Open the measure set | Abrir o conjunto de medida |
| `evaluate.notLabeled` | Label the measure set first: {labeled} of {total} labeled | Rotule primeiro o conjunto de medida: {labeled} de {total} rotuladas |
| `evaluate.notEnough` | Not enough data | Dados insuficientes |
| `evaluate.better` | {a} is better than {b} on these images | {a} é melhor que {b} nestas imagens |
| `evaluate.noDiff` | No clear difference between {a} and {b} | Sem diferença clara entre {a} e {b} |
| `evaluate.worse` | {a} is worse than {b} on these images | {a} é pior que {b} nestas imagens |
| `evaluate.sentence.boxes` | Finds about {found} of 10 {class}; {wrong} of 10 boxes it draws are wrong. | Encontra cerca de {found} de 10 {class}; {wrong} de 10 caixas que desenha estão erradas. |
| `evaluate.sentence.pixels` | Covers about {found} of 10 parts of each object; {wrong} of 10 of what it paints is wrong. | Cobre cerca de {found} de 10 partes de cada objeto; {wrong} de 10 do que pinta está errado. |
| `evaluate.sentence.images` | Right on about {found} of 10 images. | Acerta cerca de {found} de 10 imagens. |
| `evaluate.score` | Score | Score |
| `evaluate.perClass` | Per class | Por classe |
| `evaluate.perTask` | Per task | Por task |
| `evaluate.worst` | Worst images | Piores imagens |
| `evaluate.noAnnotate` | No Annotate block uses these images yet. | Nenhum bloco Anotar usa estas imagens ainda. |

## 7. Delivery

Slice **S2** (v1: n, group count, 95 % group-bootstrap interval, floors, paired verdict, per class, per task),
**S3** (`by_group` by import batch) and **S4** (cross-type compare); `measure_set_mismatch` is refused from S2
on, since versions of one Train block can already differ; see [11-delivery-plan.md](../11-delivery-plan.md)
§2 and §4. Each slice is planned in PR-sized steps from this spec when it starts. The API contract is written
per slice, like [13-slice1-contracts.md](../13-slice1-contracts.md); the `metrics` output and the endpoints are
in [10-project-pipeline.md](../10-project-pipeline.md) §3.14 and §6. Reuse CL `ml/measure/` (C&A) and
activelabel metric code.

## 8. Open questions

The measure share is decision 30 (10 §0); the share field is on the Data panel ([stage-data.md](stage-data.md) §5.5).

- **Q1** Open question: where does the measure-set chip sit on a block screen? Recommended: in the frame's chip
  slot (12 §4), shown when the block's registry entry asks for it (Annotate, Split, Train, Evaluate, Predict),
  not in each work area; the slice 1 frame has no slot yet, so slice 2 adds it once in `BlockFrame.tsx`.
- **Q2** Open question: should the per-task slice wait for S3 as this spec said before? Recommended: no; 10 §3.14
  and 11 §4 put it in S2 and CL `by_group.py` is reused as is, so it ships in S2 and S3 adds only the import
  batch grouping (spec fixed accordingly).
- **Q3** Open question: is an Evaluate run resumable (#310)? Recommended: level `no` in S2: a stopped or
  interrupted run keeps the earlier results and Run measures again from the start; per-version resume is
  revisited if measuring takes long on 100,000-image projects (decision 32).
- **Q4** Open question: which key count does the frame show for Evaluate? Recommended: the number of measure
  images measured; it uses a per-block key-line formatter in the registry ("248 measure images"), the same
  need as [stage-annotate.md](stage-annotate.md) §12 Q6; until that lands the frame's generic "{n} items" is
  accepted.

## 9. Design check (S1 D3, 2026-12-28)

Walked against [12](../12-ui-conventions.md), decisions 23, 30 and 31 and the slice 1 code (`BlockFrame`, tabs,
canvas, Data page, sidebar), as a newcomer and as an expert. AI-assisted; human sign-off is the last item.

- [x] Words of 12 §1: block screen, measure set (pt "conjunto de medida", fixed in `evaluate.again`), version
      names prefixed (m7, measure set v2), "Results" only for metrics.
- [x] State words from 12 §1.6 through the frame's `StatusChip`; stale banner is the frame's (fixed).
- [x] One primary in the frame header with `run_label` **Measure** (fixed: "Measure again" was the header
      primary).
- [x] Components of 12 §4: `BlockFrame`, `MeasureSetChip`, `ThresholdField`, `ChartWithTable`, `ThumbnailGrid`,
      `RunsTable`.
- [x] Route of 12 §5 with view state in the query (`?score=` added).
- [x] Decision 23: one measure set, mismatch refused with the fix action; unlabeled measure images state added.
- [x] Decision 30: nothing to set here; the chip links to the Data panel that owns the share.
- [x] Decision 31: images for prediction only never reach the measure set, so nothing changes here.
- [x] Fits the slice 1 frame: header holds one key count (fixed: "m7 vs m5" moved to the work area); the
      no-measure-set card is rendered by the work tab because the built blocked card only covers upstream
      blocks (fixed); the chip slot is new (Q1).
- [x] en + pt for every string, including the worse verdict, the sentences and the mismatch (added).
- [x] Newcomer: one sentence per model per annotation type (added for segmentation and classification).
- [x] Expert: per-class and per-task tables, confusion matrix, AP by size, interval with n and groups.
- [ ] Human sign-off by the designer and the UX/UI reviewer.
