# Screen spec — Evaluate block (measure models on the measure set)

Status: **draft for review** (2026-12-26, consolidation after the panel review). Prepared with AI assistance;
every decision here needs review before it becomes binding. It refines
[10-project-pipeline.md](../10-project-pipeline.md) §2.9 (measure set) and §3.14 (Evaluate). Decision 23 of
§0 is binding: every model is measured on the one project measure set. Words, components and density follow
[12-ui-conventions.md](../12-ui-conventions.md). The frame (header, back link, run controls, Parameters and
**Runs and files** tabs) is `stage/BlockFrame.tsx`; "stage" in a path is only the folder name, the screen is a block screen.

Route ([12](../12-ui-conventions.md) §5): `/p/:pid/blocks/:bid/evaluate` (`?versions=m5,m7`, `?class=`, `?view=worst`;
frame tabs `parameters` and `files`). Slice: S2 (v1), S3 (by group), S4 (cross-type compare).

Not specified here yet and therefore **later** (after S2, planned with S3): the external frozen `dataset`
input for domain shift ([10](../10-project-pipeline.md) §3.14) and the per-task slice. v1 measures on the
measure set only.

## 1. Goals

| Who | Wants to | Gets |
|---|---|---|
| Newcomer | Know if the model is good enough | One plain sentence per model ("finds about 7 of 10 vehicles; 2 of 10 boxes it draws are wrong"), `n` images and an interval, never a bare mean |
| Expert | Compare two versions or a foundation and a traditional model | Paired verdict (CL `ml/measure/compare.py`), per-class table, confusion matrix, AP by object size |
| Annotator | Fix what the model gets wrong | Gallery of the worst measure images opening them in Annotate (blind rule kept: no suggestions) |

## 2. Patterns mirrored

- CL measure screen: plain sentence, `n` and a 95 % group-bootstrap interval, per-class floors with
  "not enough data" (`FLOOR_PER_CLASS` = 10), paired verdict words ("better", "no clear difference",
  "worse"), per-task slices (`by_group.py`).
- activelabel metrics: COCO mAP checked against pycocotools, mask mAP, mIoU, Dice, confusion matrix.

## 3. Layout (desktop ≥ 1024 px)

```text
┌ ‹ Canvas  Evaluate   [● Up to date] m7 vs m5 · measure set v2 (248 images)  [Measure again on measure set v2] ┐
│ Tabs: Evaluate · Parameters · Runs and files          (Worst images: a section, ?view=worst)  │
├────────────────────────────────────────────────────────────────────────────────────────────────┤
│ Versions [m7 current ×] [m5 ×] [+ Add]          Measure set v2 · 248 images · 61 groups (chip)  │
│ ┌ m7 ───────────────────────────────┐ ┌ m5 ─────────────────────────────┐                     │
│ │ Finds about 7 of 10 vehicles;     │ │ Finds about 6 of 10 vehicles;   │                     │
│ │ 2 of 10 boxes it draws are wrong. │ │ 3 of 10 boxes are wrong.        │                     │
│ │ mAP50 0.71 (0.66–0.75)            │ │ mAP50 0.64 (0.59–0.69)          │
│ on 248 images, 61 groups          │ │ on 248 images, 61 groups        │                     │
│ └───────────────────────────────────┘ └─────────────────────────────────┘                     │
│ Verdict: m7 is better than m5 on these images (paired, 61 groups).                             │
│ Per class  [table: class · n · precision · recall · AP50 · note "not enough data"]  [Chart|Table]│
│ Confusion matrix (table with chart toggle) · AP by object size (small / medium / large)        │
└────────────────────────────────────────────────────────────────────────────────────────────────┘
```

- The header shows the active language only (this spec lists the pt string in §6).
- Tablet: cards stack; tables scroll horizontally with a sticky first column. Phone: sentence cards and the
  verdict only, tables behind "Show details".
- Threshold field (`common/forms/ThresholdField.tsx`) for precision and recall at the chosen score; changing
  it never re-runs (read-time).

## 4. States

| State | Shows |
|---|---|
| No measure set | Blocked card "Set aside images to measure first" with a link to the Data measure-set panel (refused with `input_not_ready`, reason "no measure set") |
| Measure set below the floor | Results with "not enough data" per class, no verdict |
| Versions on different measure sets | Refusal `measure_set_mismatch`: "m3 was measured on measure set v1; measure it again on measure set v2" with **Measure again on measure set v2** |
| Running | Progress per version; earlier results stay visible, dimmed |
| Needs a run | Banner "New measure images or a new current version. Measure again to update." |

## 5. Interactions

- **Add version** opens the model picker filtered to this project's versions (and imported models).
  "Every version of Train X" is a link option.
- **Worst images** section (`?view=worst`): paged grid (`ThumbnailGrid`), sorted by per-image loss; click opens the image in
  Annotate with the measure chip; never offers suggestions.
- **Make current** is not here; it stays on the Train Versions tab, which shows this verdict.

## 6. Copy (en / pt)

| Key | en | pt |
|---|---|---|
| `evaluate.title` | Evaluate | Avaliar |
| `evaluate.again` | Measure again on measure set v{n} | Medir de novo no measure set v{n} |
| `evaluate.interval` | {value} ({low}–{high}) on {n} images, {groups} groups | {value} ({low}–{high}) em {n} imagens, {groups} grupos |
| `evaluate.noMeasureSet` | Set aside images to measure first | Separe imagens para medir primeiro |
| `evaluate.notEnough` | Not enough data | Dados insuficientes |
| `evaluate.better` | {a} is better than {b} on these images | {a} é melhor que {b} nestas imagens |
| `evaluate.noDiff` | No clear difference between {a} and {b} | Sem diferença clara entre {a} e {b} |
| `evaluate.worstTab` | Worst images | Piores imagens |

## 7. Delivery

Slice **S2** (v1: n, group count, 95 % group-bootstrap interval, floors, paired verdict, per class),
**S3** (`by_group`) and **S4** (cross-type compare, `measure_set_mismatch`); see
[11-delivery-plan.md](../11-delivery-plan.md) §2 and §4. Each slice is planned in PR-sized steps from this
spec when it starts. The API contract is written per slice, like
[13-slice1-contracts.md](../13-slice1-contracts.md); the `metrics` output and the endpoints are in
[10-project-pipeline.md](../10-project-pipeline.md) §3.14 and §6. Reuse CL `ml/measure/` (C&A) and
activelabel metric code.

## 8. Open questions

None specific to this screen; the measure share is open in 10 §12.2.
