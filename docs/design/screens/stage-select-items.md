# Screen spec — Select items block (filter a set of images)

Status: **draft for review** (2026-12-26, consolidation after the panel review). Prepared with AI assistance;
every decision here needs review before it becomes binding. It refines
[10-project-pipeline.md](../10-project-pipeline.md) §3.3. Words, components and density follow
[12-ui-conventions.md](../12-ui-conventions.md); the frame is `stage/BlockFrame.tsx` (a block screen).

Route ([12](../12-ui-conventions.md) §5): `/p/:pid/blocks/:bid/select`; frame tabs `parameters` and `files`.
Slice: S2.

## 1. Goals

Narrow the images that flow downstream (one site, one class, unlabeled only, a date range) without
copying anything, and optionally freeze the result as a dataset version (kind `export`).

## 2. Patterns mirrored

- CL Data filters (task, job, labeled state, class, search by file name) and its saved views.
- activelabel `images/filters.py` (tags and import batch are not taken: tags and metadata fields are
  deferred, [11](../11-delivery-plan.md) §5).

## 3. Layout (desktop ≥ 1024 px)

```text
┌ ‹ Canvas  Select items  [● Needs a run] 1,240 → 312 images                  [Run block ▾] ┐
│ Tabs: Select · Parameters · Runs and files                                              │
├──────────────────────────────┬──────────────────────────────────────────────────────────┤
│ Rules (all must match)       │ Preview: 312 images (paged grid, 50 per page)            │
│ Task      [site A ×] [+]     │ [thumb][thumb][thumb] ...                                │
│ Labeled   (•) any ( ) yes ( ) no                                                        │
│ Class     [car ×] [+]        │                                                          │
│ Measure set (•) keep ( ) leave out ( ) only                                             │
│ Sample    [   ] images (seeded)                                                         │
│ [ ] Freeze as a dataset version (export) on run                                         │
└──────────────────────────────┴──────────────────────────────────────────────────────────┘
```

- The preview count updates live (debounced); the grid is `ThumbnailGrid`, paged.
- Tablet: rules above the grid. Phone: rules and count only.

## 4. States

| State | Shows |
|---|---|
| No input linked | Blocked card "Link an Import or another block to choose from" |
| Zero matches | "No images match these rules" with the rule that removed the most |
| Needs a run | Banner when the input or the rules changed since the last run |

## 5. Rules

- Ignored images never pass. There is **no tag rule**: tags and metadata fields are deferred (11 §5).
- **Relation to Annotate.** Measure images are **kept by default**: membership is a role on the item
  ([10](../10-project-pipeline.md) §2.9), so this block does not hide them, and the blocks downstream apply the
  blind rule themselves (no suggestions, no batch accept in Annotate; Train never reads them). The option
  **Leave out the measure set** is off by default; **only** is offered for labeling the measure set first.
- **Freeze** writes a `dataset_versions` row of kind `export` (§2.8) and makes the output a `dataset`; the
  `export` kind arrives in S2 with this block (11 §4 lists it with the other S2 kinds). Without Freeze the
  output is a live `items` set.
- Rules are params, so changing them turns the block and its downstream to **Needs a run**.

## 6. Copy (en / pt)

| Key | en | pt |
|---|---|---|
| `select.title` | Select items | Selecionar itens |
| `select.count` | {n} images match | {n} imagens atendem às regras |
| `select.freeze` | Freeze as a dataset version on run | Congelar como versão de dataset ao executar |
| `select.measure` | Measure set | Measure set |
| `select.leaveOut` | Leave out the measure set | Deixar o measure set de fora |

## 7. Delivery

Slice **S2** ([11-delivery-plan.md](../11-delivery-plan.md) §4), planned in PR-sized steps when S2 starts. The
API contract is written per slice, like [13-slice1-contracts.md](../13-slice1-contracts.md); the filters are
keyset queries ([10-project-pipeline.md](../10-project-pipeline.md) §3.3, §6).

## 8. Open questions

None specific to this screen.
