# Screen spec — Select items block (filter a set of images)

Status: **draft for review** (2026-12-26, consolidation after the panel review). Prepared with AI assistance;
every decision here needs review before it becomes binding. It refines
[10-project-pipeline.md](../10-project-pipeline.md) §3.3. Words, components and density follow
[12-ui-conventions.md](../12-ui-conventions.md); the frame is `stage/BlockFrame.tsx`.

Route: `/p/:pid/blocks/:bid/select`. Slice: S2.

## 1. Goals

Narrow the images that flow downstream (one site, one class, unlabelled only, a date range) without
copying anything, and optionally freeze the result as a dataset version.

## 2. Patterns mirrored

- CL Data filters (task, job, labelled state, class, search by file name) and its saved views.
- activelabel `datasets/` filters by tag and import batch.

## 3. Layout (desktop ≥ 1024 px)

```text
┌ ← Canvas  Select items · Selecionar itens  [● Stale] 1,240 → 312 images        [Run ▾] ┐
│ Tabs: Filter · Parameters · Runs and files                                              │
├──────────────────────────────┬──────────────────────────────────────────────────────────┤
│ Rules (all must match)       │ Preview: 312 images (paged grid, 50 per page)            │
│ Task      [site A ×] [+]     │ [thumb][thumb][thumb] ...                                │
│ Labelled  (•) any ( ) yes ( ) no                                                        │
│ Class     [car ×] [+]        │                                                          │
│ Measure set (•) leave out ( ) only                                                      │
│ Tags / import batch [+]      │                                                          │
│ Sample    [   ] images (seeded)                                                         │
│ [ ] Freeze as a dataset version on run                                                  │
└──────────────────────────────┴──────────────────────────────────────────────────────────┘
```

- The preview count updates live (debounced); the grid is `ThumbnailGrid`, paged.
- Tablet: rules above the grid. Phone: rules and count only.

## 4. States

| State | Shows |
|---|---|
| No input linked | Blocked card "Link an Import or another block to choose from" |
| Zero matches | "No images match these rules" with the rule that removed the most |
| Stale | Banner when the input or the rules changed since the last run |

## 5. Rules

- Ignored images never pass. Measure images are left out by default (they go only to Annotate and
  Evaluate); "only" is offered for labelling the measure set first.
- **Freeze** writes a `dataset_versions` row (§2.8) and makes the output a `dataset`; without it the output
  is a live `items` set.
- Rules are params, so changing them makes the block and its downstream stale.

## 6. Copy (en / pt)

| Key | en | pt |
|---|---|---|
| `select.title` | Select items | Selecionar itens |
| `select.count` | {n} images match | {n} imagens atendem às regras |
| `select.freeze` | Freeze as a dataset version on run | Congelar como versão de dataset ao executar |
| `select.measure` | Measure set | Conjunto de medida |

## 7. Open questions

None specific to this screen.
