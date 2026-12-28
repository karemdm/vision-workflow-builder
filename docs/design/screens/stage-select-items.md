# Screen spec — Select items block (filter a set of images)

Status: **draft for review** (2026-12-26, consolidation after the panel review; design check S1 D3 on
2026-12-28, §9). Prepared with AI assistance; every decision here needs review before it becomes binding. It
refines [10-project-pipeline.md](../10-project-pipeline.md) §3.3. Words, components and density follow
[12-ui-conventions.md](../12-ui-conventions.md); the frame is `stage/BlockFrame.tsx` (a block screen).

Route ([12](../12-ui-conventions.md) §5): `/p/:pid/blocks/:bid/select`; frame tab `files`. Registry: work tab
`select`, `defaultView` `select`, `ownParameters: true` (the Select tab **is** the block's parameters, as
Import's `import` tab, so there is no separate Parameters tab). Slice: S2.

## 1. Goals

Narrow the images that flow downstream (one site, one class, unlabeled only, a random sample) without
copying anything, and optionally freeze the result as a dataset version (kind `export`).

| Who | Wants to | Gets |
|---|---|---|
| Newcomer | "Only the images of site A" | Rules in plain words, a live count and a preview grid; nothing is copied |
| Expert | Re-runnable subsets for experiments ("train on site A, test on site B", learning curves) | Rules as params (canvas history), seeded sample, Freeze as `export` |

## 2. Patterns mirrored

- CL Data filters (task, job, labeled state, class, search by file name) and its saved views.
- activelabel `images/filters.py` (tags and import batch are not taken: tags and metadata fields are
  deferred, [11](../11-delivery-plan.md) §5).

## 3. Layout (desktop ≥ 1024 px)

```text
┌ ‹ Canvas  [Select items ▾]  [● Needs a run] 312 items                                  [Run block ▾] ┐
│ Tabs: Select · Runs and files                                                                       │
├────────────────────────────────────┬────────────────────────────────────────────────────────────────┤
│ Rules (all must match)             │ 312 of 1,240 images match (preview, paged grid)               │
│ Task      [site A ×] [+]           │ [thumb][thumb][thumb] ...                                      │
│ Job       [Any ▾]                  │                                                                │
│ Label status [Any ▾]               │                                                                │
│ Class     [car ×] [+]              │                                                                │
│ File name [contains…]              │                                                                │
│ Measure set (•) keep ( ) leave out ( ) only                                                         │
│ For prediction only (•) keep ( ) leave out ( ) only                                                 │
│ Finding   [Any ▾]   (only when a curation block feeds this one, S3)                                 │
│ Sample    [   ] images · seed [7] [New seed]                                                        │
│ [ ] Freeze as a dataset version on run                                                              │
└────────────────────────────────────┴────────────────────────────────────────────────────────────────┘
```

- **Header** (the slice 1 frame as built): the state chip and the block's one key count, the output size
  (`key_count`, "312 items"); the input size "of 1,240" sits in the preview heading, not in the header.
- The preview count updates live (debounced 300 ms, `aria-live="polite"`); the grid is `ThumbnailGrid`,
  paged by columns × rows (12 §2).
- **Label status** (10 §3.3): Any, Not labeled, Has suggestions, Labeled, Complete (CL `complete` / `absent`).
- **Rule edits** change the canvas draft, as Import's tab does in slice 1 (no save per keystroke); Run block
  saves a valid draft first ("Saved as canvas v13"). One editor of the params: the frame's read-only
  Parameters tab is not shown (`ownParameters`).
- Tablet: rules above the grid. Phone: rules read-only and the count only.

## 4. States

| State | Shows |
|---|---|
| No input linked | The Select tab shows "Link an Import or another block to choose from" + **Open on canvas**; Run is disabled with the validation reason (13 §7) |
| Input never ran | The frame's blocked card ("{block} has not run yet", with Run {block}), as built in slice 1 |
| Zero matches | "No images match these rules" with the rule that removed the most |
| Needs a run | The frame's stale banner when the input or the rules changed since the last run |

## 5. Rules

- Ignored and trashed images never pass. There is **no tag rule**: tags and metadata fields are deferred (11 §5).
- **Relation to Annotate.** Measure images are **kept by default**: membership is a role on the item
  ([10](../10-project-pipeline.md) §2.9), so this block does not hide them, and the blocks downstream apply the
  blind rule themselves (no suggestions, no batch accept in Annotate; Train never reads them). The option
  **Leave out the measure set** is off by default; **only** is offered for labeling the measure set first.
- **For prediction only** (decision 31, `items.predict_only`): the same three choices, default keep. The
  blocks downstream apply decision 31 themselves (Annotate's queue and the measure set skip those images);
  **only** feeds a Predict branch with just those images.
- **Sample** is the limit: a seeded random sample of n images (rank by hash(seed, item id), as the measure
  set draw), so a re-run gives the same images. There is no sort: the output is a set, and Annotate and Train
  order it themselves (§8 Q1).
- **Freeze** writes a `dataset_versions` row of kind `export` (§2.8) and makes the output a `dataset`; the
  `export` kind arrives in S2 with this block (11 §4 lists it with the other S2 kinds). Without Freeze the
  output is a live `items` set.
- Rules are params, so changing them turns the block and its downstream to **Needs a run**.
- No Resume (#310): the run is a query, level `no`.

## 6. Copy (en / pt)

pt says "conjunto de medida" for the measure set (12 §1.1).

| Key | en | pt |
|---|---|---|
| `select.title` | Select items | Selecionar itens |
| `select.rules` | Rules (all must match) | Regras (todas devem valer) |
| `select.count` | {n} of {total} images match | {n} de {total} imagens atendem às regras |
| `select.task` | Task | Task |
| `select.job` | Job | Job |
| `select.labelStatus` | Label status | Situação do rótulo |
| `select.status.unlabeled` | Not labeled | Sem rótulo |
| `select.status.suggested` | Has suggestions | Com sugestões |
| `select.status.labeled` | Labeled | Rotulada |
| `select.status.complete` | Complete | Completa |
| `select.class` | Class | Classe |
| `select.fileName` | File name contains | Nome do arquivo contém |
| `select.measure` | Measure set | Conjunto de medida |
| `select.keep` | Keep | Manter |
| `select.leaveOut` | Leave out the measure set | Deixar o conjunto de medida de fora |
| `select.only` | Only these | Só estas |
| `select.predictOnly` | For prediction only | Só para predição |
| `select.leaveOutPredictOnly` | Leave out images for prediction only | Deixar de fora as imagens só para predição |
| `select.finding` | Finding | Achado |
| `select.sample` | Sample: {n} images | Amostra: {n} imagens |
| `select.seed` | Seed | Semente |
| `select.newSeed` | New seed | Nova semente |
| `select.freeze` | Freeze as a dataset version on run | Congelar como versão de dataset ao executar |
| `select.noInput` | Link an Import or another block to choose from. | Ligue um bloco Importar ou outro bloco para escolher a partir dele. |
| `select.openCanvas` | Open on canvas | Abrir no canvas |
| `select.none` | No images match these rules. | Nenhuma imagem atende a estas regras. |
| `select.noneWhy` | The rule “{rule}” removed the most images. | A regra “{rule}” removeu mais imagens. |

## 7. Delivery

Slice **S2** ([11-delivery-plan.md](../11-delivery-plan.md) §4), planned in PR-sized steps when S2 starts. The
API contract is written per slice, like [13-slice1-contracts.md](../13-slice1-contracts.md); the filters are
keyset queries ([10-project-pipeline.md](../10-project-pipeline.md) §3.3, §6) on the project-wide items route
that the Data page also needs (slice 1 lists items one task at a time).

## 8. Open questions

- **Q1** Open question: 10 §3.3 lists "sort and limit"; does the block need a sort? Recommended: no in S2: the
  output is a set, Sample covers the limit, and the blocks that order images (Annotate, Train) do it
  themselves; a sort is added only with a block that reads order.
- **Q2** Open question: is the Finding rule in S2? Recommended: no; it appears with the curation blocks (S3) and
  only when one of them feeds this block.

## 9. Design check (S1 D3, 2026-12-28)

Walked against [12](../12-ui-conventions.md), decisions 23, 30 and 31 and the slice 1 code (`BlockFrame`, tabs,
canvas, Data page, sidebar), as a newcomer and as an expert. AI-assisted; human sign-off is the last item.

- [x] Words of 12 §1: block name "Select items" / "Selecionar itens", Items in heads and images in sentences,
      pt "conjunto de medida" (fixed in `select.measure`, `select.leaveOut`).
- [x] State words from 12 §1.6; stale banner and blocked card are the frame's (fixed).
- [x] One primary in the frame header (Run block); no footer primary.
- [x] Components of 12 §4: `BlockFrame`, `ThumbnailGrid`, `RunsTable`; the Select tab is the parameters form
      (`ownParameters`, as Import), because the built frame's Parameters tab is read-only (fixed).
- [x] Route of 12 §5.
- [x] Decision 23: measure images kept by default, the blind rule stays with the blocks downstream.
- [x] Decision 30: nothing to set here.
- [x] Decision 31: a For prediction only rule added, default keep (fixed).
- [x] Fits the slice 1 frame: one key count in the header (fixed: "1,240 → 312" moved to the preview); the
      built blocked card covers an input that never ran; "no input linked" is the tab's own card (fixed).
- [x] Rules match 10 §3.3: job, label status, file name and seed added; finding in S3; no sort (Q1).
- [x] en + pt for every string (rule labels, states and seed added).
- [x] Newcomer: plain rule names, live count, preview; nothing copied.
- [x] Expert: seeded sample, Freeze as `export`, rules in the canvas history.
- [ ] Human sign-off by the designer and the UX/UI reviewer.
