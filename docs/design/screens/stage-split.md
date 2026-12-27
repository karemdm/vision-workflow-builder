# Screen spec — Split block screen (preview, leak report, inheritance; test part = measure set)

Status: **draft for review** (issue #173). Prepared with AI assistance; every
decision here needs review before it becomes binding. It refines
[10-project-pipeline.md](../10-project-pipeline.md) §2.8 (dataset versions), §3.12 (Split), §3.18
(validity) and §2.9 (the measure set is the test part, decision 23). Decisions 8, 14 and 16 of §0 are
binding: train / val / test only for traditional models; activelabel's split is mirrored as is.

The header, block switcher, run controls, **Parameters** and **Runs and files** tabs are the block screen frame
of [stage-data.md](stage-data.md) §3. Source abbreviations (**CL**, **AL**, `AL:JS/`) as defined there.

Routes ([12](../12-ui-conventions.md) §5): `/p/:pid/blocks/:bid/split` (the form and live preview, default tab),
`/p/:pid/blocks/:bid/versions` (the splits made, `?split=v4` for one) and the frame tabs `parameters` and
`files`.

## 0. Consolidation (2026-12-26)

After three rounds of panel review the pipeline spec was consolidated ([10](../10-project-pipeline.md) §0 decisions 22–29, [11](../11-delivery-plan.md), [12](../12-ui-conventions.md)). Where this spec disagrees with the points below, the points below win; the main contradictions are also fixed in place.

- **The test part is the measure set** (decision 23): no test % field and no "Lock the test part" toggle. Train
  and val shares are drawn from the rest (activelabel's 70/20 renormalised) or K-fold; refused with
  `split_no_measure_set` when the project has none ([10](../10-project-pipeline.md) §3.12).
- **Groups come from the group map** (10 §2.10); missing embedding groups give a recorded warning
  (`split_groups_incomplete`), not a refusal.
- Split feeds only a traditional Train block; **Export dataset** is a button on the split row (decision 25).
- The run label is **Create split / Criar split**; a made split is named **split v4** ([12](../12-ui-conventions.md) §1.3).
- Split ships in slice 4 ([11](../11-delivery-plan.md)).

## 1. What exists today

Nothing: no dataset versions, splitter or leak check. `tasks/splitting.py` splits **tasks into jobs**, not
datasets. The old "Train" placeholder is retired. AL has the whole feature (`datasets/` backend,
`AL:JS/datasets/*.js`, `docs/DATASETS.md`); this screen turns AL's **New version** dialog into the block's
full screen (decision 16) and AL's version list into its Versions tab.

## 2. Goals and personas

**Goal:** make a frozen, reproducible train / val / test (or K-fold) version of the annotated items, see
before creating it how classes, groups and videos land in each part, catch leaks, and keep the same test
part across retraining rounds.

| Persona | Need | Answer |
|---|---|---|
| Newcomer | "Make a split for training" | Test = measure set; train/val from the rest (AL 70/20 renormalised), seed 42, near-duplicates and video frames kept together; one **Create split** |
| Data scientist | Rare classes in every part, no leakage | Live class table per part with missing-class warnings; leak report by SHA, pHash and embeddings |
| ML engineer, retraining | Compare models on the same test | "Start from split v{n}", test fixed by the measure set; preview shows "from version" vs "new" |
| Same person, later | Know when a split is out of date | **Needs a run** chip with counts and "New split from this one" |

## 3. Patterns mirrored

| Source | What we take | Deviation and why |
|---|---|---|
| AL New version (`AL:JS/datasets/new_version.js`; `datasets/splitter.py`, `groups.py`) | Two-column form with an `aside` preview, `aria-live`, debounced 400 ms ("Calculating…"); nothing saved until Create; defaults train 70 / val 20 renormalised over the non-measure items (no test %, decision 23), K-fold 2–10, seed 42 (0–4294967295), background off, note; group modes none / task / cluster / folder (level 1–10) / csv; "Spread the map groups"; video "Cut into distant segments when needed" vs "Always keep whole", safety gap 0.5 s | **Tasks** picker removed: the items come from the block's `items` input (the canvas decides what reaches Split). Adds "Only items of jobs marked done" (pipeline Q9, off) |
| AL inheritance (`AL:JS/datasets/inherit_ui.js`; `datasets/inherit.py`) | "Start from" select, help text, preview rows "from version {n}" / "new", "The test part is the same as in version {n}.", mode taken from the base | Default base = the latest version of this block (AL defaults to None), Q1 |
| AL preview content | Sizes per part with the real share and "Requested {asked}%: the images ended up split {real}%…"; class table rarest first, 8 rows + "Show all classes", 0 cell with warning icon; composition chart; warning codes (class_missing, ratio_drift > 5 pp, group_too_big, few_images < 5, video_parts_shared, no_curation, classes_unused…) | — |
| AL leak report (`AL:JS/datasets/leaks.js`; `datasets/leaks.py`, `leak_recheck.py`) | Exact SHA-256, pHash ≤ 6 bits, embeddings ≤ 0.02 cosine distance; clean line "No near-identical images in different parts." + "Compared by: …"; found = `role=alert` box with counts per part pair and **See the pairs** dialog (side by side, kind and distance, up to 100 pairs); rechecked versions note | Hints point to the Duplicates block instead of AL's Curation / Explore pages |
| AL version list and stale (`AL:JS/datasets/*.js`; `datasets/stale.py`) | Columns Version, Created, Requested split, Images, Checks, Note; "Incomplete" badge; stale = changed / added / removed / ignored / restored with "New version from this one"; "Create it anyway (this version cannot be used to train)" on an empty part | "Train with this version" becomes **Open Train** (the canvas links Train), Q3; export is the **Export dataset** action on the split row, Q4 |
| CL `docs/UX.md` principles 2 and 9 | Every count is a link to the filtered grid; small-n honesty ("few images") | — |

## 4. Layout

Work tabs: **Split** (the form and preview, default when no split exists yet) · **Versions** (the splits made,
default after the first) · Parameters · Runs and files. Parameters holds the same fields as the Split tab;
the Split tab is the readable view with the live preview, and **Create split** = Run block.

### 4.1 Desktop (≥ 1024 px): Split tab

```
┌ frame: ‹ Canvas  [Split ▾]  ○ Needs a run · split v3 · 1,180 images · 12 changed        [Create split] ┐
├──────────────────────────────────────────┬─────────────────────────────────────────────────────────────┤
│ Input   1,240 items from Annotate        │ Preview                              (aria-live, 400 ms)    │
│         1,180 with labels · 60 left out  │  train 826 (70.0 %) ▓▓▓▓▓▓▓  val 236 (20.0 %) ▓▓  test 118 │
│         (no labels 42, ignored  18) ›    │  Requested 20 %: the images ended up split 19.8 % (groups…)  │
│ ☐ Only items of jobs marked done         │                                                             │
│ Mode   (•) Train/validation/test ( ) K-fold│ Objects per class    train        val        test         │
│ Parts  train [70] val [20] %             │  Snow (rarest)       41  5 %     12  5 %    ⚠ 0  class missing│
│        test = measure set v2 (118 images)│  Hail                88 11 %     25 10 %    12 10 %          │
│ Seed   [42]  The same options and seed   │  … Show all classes (12)                                    │
│        always give the same split.       │ Composition of each part  ▇▅▂ (chart, table toggle)         │
│ Start from [split v3 ▾]                  │  train: 790 from split v3 · 36 new                         │
│   The test part is the measure set, so   │  test:  118 from split v3 · 0 new  The test part is the     │
│   models of different runs are compared  │         same as in split v3.                                │
│   on the same images.                    │ Leaks  ✓ No near-identical images in different parts.       │
│ Keep in the same part [Images of the same│        Compared by: identical content, perceptual hash,     │
│   task ▾]                                │        embeddings.                                          │
│ ☐ Include images without objects         │ Warnings  ⚠ Snow has no object in test. ›                   │
│ ▸ Advanced (videos, safety gap, map)     │                                                             │
│ Note [                                ]  │                                                             │
├──────────────────────────────────────────┴─────────────────────────────────────────────────────────────┤
│                                                     ☐ Create it anyway (cannot be used to train) [Create split] │
```

- **Input** summary: items reaching the block and what is left out with reasons (no labels of the project
  task type, ignored, pre-annotations not reviewed, `accepted_batch` labels by default, Q2); "›" opens the
  grid filtered.
- **K-fold** (deferred to S5, 11 §5): K [5] (2–10, capped by `max_kfold`); the test part is still the measure
  set; the class table gets one column per fold plus test.
- **Advanced**: videos "Cut into distant segments when needed" (default) / "Always keep whole"; safety gap
  switch on, [0.5] s (> 0, ≤ 3600); "Spread the map groups"; cluster and map options disabled with
  "Run the Duplicates block with embeddings to use its groups." when there is no map.
- Primary button sits bottom right and in the frame header (CL principle 8); disabled with the reason
  (`split_no_labels`, `split_no_measure_set`, train and val over 100 %).

### 4.2 Desktop: Versions tab

```
│ Splits                                                                                           │
│ Split    Created   Requested split        Images  Checks             Note          Actions       │
│ ▾ split v4  26 Dec 70/20 · from split v3  1,180   —                  after March   Open Train ⋯  │
│    train 826 · val 236 · test 118 (measure set v2) · seed 42 · group: task · Leaks: none          │
│    ⚠ Images or annotations changed after this split (12 images): create a new split to train     │
│      with them.   [New split from this one]                                                       │
│ ▸ split v3  20 Dec 70/20                  1,104   ⚠ 2 warnings                     Open Train ⋯  │
│ ▸ split v1  12 Dec 70/20                  640     Incomplete                                      │
```

Row ⋯: New split from this one, Edit note, Export dataset (an action row), See the pairs (when leaks),
**Delete output files** (decision 12: a split is the block run's output; dependents listed). Expanded row: parts, inheritance, seed, group mode, gap, leak
summary, warnings, the class table (read-only), and the runs and models that used it.

### 4.3 Tablet and phone

- Tablet: preview moves under the form (sticky summary bar "train 826 · val 236 · test 118 · ✓ no leaks"
  that scrolls to it); class table scrolls inside its box with a sticky first column.
- Phone: Versions tab only, read-only cards (pipeline §7); the Split tab shows "Create splits on a larger
  screen." and the latest split's summary.

## 5. States

| State | What shows |
|---|---|
| No input / no labels | "No annotated items reach this block." + link to the Annotate block; Create disabled (`split_no_labels`) |
| No measure set | Create disabled with the reason (`split_no_measure_set`): "Draw the measure set first." + link to the Data measure-set panel |
| Foundation Train downstream | The canvas refuses the link as a port mismatch (`port_kind_mismatch`: a split is a `dataset`, foundation Train takes `items`); here a note "Foundation training does not use a split." when the only consumer is foundation |
| Calculating | Preview keeps the last result dimmed with "Calculating…"; errors keep the form usable |
| Part empty | 409 `dataset_part_empty` (S4; a code of this block only): warning + "Create it anyway (this split cannot be used to train)" switch |
| Leaks found | `role=alert`: "{n} pairs of near-identical images in different parts ({images} images): the metrics may be optimistic." + See the pairs + hint "Keep near duplicates together: run Duplicates, keep videos whole, or keep groups together." |
| Partly compared | Info: "Only identical copies were compared: near-identical images were not checked." + "Run the Duplicates block to compare perceptual hashes and embeddings too." |
| Needs a run | Frame chip **Needs a run**; Versions banner with counts; Train downstream shows the softer AL line, never blocks |
| Incomplete | Badge "Incomplete" + "Some images of this split were deleted from the project." Cannot train or export |
| Created | Toast "Split v{n} created. Next: train a model with it." + Open Train |

## 6. Interactions

1. **Change a field**: preview recomputes after 400 ms (dry run); focus never moves; the summary line is
   announced once when it settles.
2. **Start from a split**: chooses the base (train and val are inherited; the test part is always the measure set), takes the base's mode and K
   ("v{n} uses the other split mode: choose None to change the mode."); preview shows inherited vs new.
3. **Group by CSV**: file picker; "File read: {name}" or the row error; ≤ 200,000 rows.
4. **See the pairs**: dialog with pairs side by side (part, file, kind, distance), "Showing {shown} of {n}
   pairs.", Open in Review per pair.
5. **Create split** = Run block (a `cpu` activity of seconds to minutes); the frame shows progress; the
   new split opens expanded in Versions.
6. **Delete output files** of a split: Runs and files rules (pipeline §6.3): dependents listed; a split used by
   a running Train is refused.

## 7. Keyboard and screen reader

- Form in reading order, the preview after it in the DOM with `aria-live=polite` and a heading "Preview";
  "Skip to preview" link at the top of the form.
- Parts inputs: labelled "Train share, percent"; the colour bar is decorative (`aria-hidden`), the total is
  text.
- Class table: `<table>` with caption "Objects per class in each part", row headers, a 0 cell has sr-only
  "class missing from this part".
- Chart: `role=img` with a summary label + "View as a table".
- Versions table: caption "Splits", expand buttons `aria-expanded`.
- Leak dialog: list of pairs, each a group "Pair 3 of 12: train street_041.jpg and test street_042.jpg,
  perceptual hash, 4 bits apart".

## 8. Copy (en / pt)

Keys in `frontend/src/blocks/split/i18n/{en,pt}.json` under `split.*`, from AL `ds.*` where they fit
(UTF-8 from the AL JSON). pt keeps split, fold, K-fold, seed, pHash, embeddings.

| Key | en | pt |
|---|---|---|
| `tabs.split` | Split | Split |
| `tabs.versions` | Versions | Versões |
| `input.summary` | {items} items from {block} · {labeled} with labels · {left} left out | {items} itens de {block} · {labeled} com rótulos · {left} deixados de fora |
| `input.acceptedOnly` | Only items of jobs marked done | Só itens de jobs marcados como concluídos |
| `mode.tvt` | Train/validation/test | Treino/validação/teste |
| `mode.kfold` | K-fold | K-fold |
| `parts.total` | Total: {total}% | Total: {total}% |
| `seed.help` | The same options and seed always give the same split. | As mesmas opções e o mesmo seed sempre dão o mesmo split. |
| `base.label` | Start from | Começar de |
| `base.none` | None (split everything again) | Nenhum (fazer o split de tudo de novo) |
| `base.help` | The images already in that split stay in the same part (or fold); only the new images are split. | As imagens que já estão nessa versão ficam na mesma parte (ou fold); só as imagens novas entram no split. |
| `base.measure` | Test part = measure set v{n} | Parte de teste = measure set v{n} |
| `base.measureHelp` | Every model is measured on the measure set, so the test part is fixed by it. Train and val come from the rest. | Todo modelo é medido no measure set, então ele fixa a parte de teste. Treino e validação vêm do resto. |
| `base.sameTest` | The test part is the same as in split v{n}. | A parte de teste é a mesma do split v{n}. |
| `base.fromNew` | {from} from split v{n} · {new} new | {from} do split v{n} · {new} novas |
| `group.label` | Keep in the same part | Manter na mesma parte |
| `group.none` | Only videos and near duplicates | Só vídeos e quase duplicatas |
| `group.task` | Images of the same task | Imagens da mesma task |
| `group.cluster` | Images of the same group of the similarity map | Imagens do mesmo grupo do mapa de similaridade |
| `group.folder` | Images of the same folder | Imagens da mesma pasta |
| `group.csv` | Groups of a CSV file (image, group) | Grupos de um arquivo CSV (imagem, grupo) |
| `background` | Include images without objects (background) | Incluir imagens sem objetos (fundo) |
| `video.cut` | Cut into distant segments when needed | Cortar em trechos distantes quando preciso |
| `video.whole` | Always keep whole | Sempre manter inteiro |
| `preview.calculating` | Calculating… | Calculando… |
| `preview.drift` | Requested {asked}%: the images ended up split {real}% (groups and rare classes move them). | Pedido {asked}%: as imagens ficaram com {real}% no split (grupos e classes raras as movem). |
| `preview.classMissing` | class missing from this part | classe ausente nesta parte |
| `leak.clean` | No near-identical images in different parts. | Nenhuma imagem quase idêntica em partes diferentes. |
| `leak.comparedBy` | Compared by: {methods}. | Comparadas por: {methods}. |
| `leak.found` | {n} pairs of near-identical images in different parts ({images} images): the metrics may be optimistic. | {n} pares de imagens quase idênticas em partes diferentes ({images} imagens): as métricas podem ser otimistas. |
| `leak.see` | See the pairs | Ver os pares |
| `leak.partial` | Only identical copies were compared: near-identical images were not checked. | Só cópias idênticas foram comparadas: imagens quase idênticas não foram verificadas. |
| `create` | Create split | Criar split |
| `createAnyway` | Create it anyway (this split cannot be used to train) | Criar mesmo assim (este split não pode ser usado para treinar) |
| `created` | Split v{n} created. Next: train a model with it. | Split v{n} criado. Próximo passo: treinar um modelo com ele. |
| `stale` | Images or annotations changed after this split ({n} images): create a new split to train with them. | Imagens ou anotações mudaram depois deste split ({n} imagens): crie um split novo para treinar com elas. |
| `fromThis` | New split from this one | Novo split a partir deste |
| `incomplete` | Some images of this split were deleted from the project. | Algumas imagens deste split foram apagadas do projeto. |
| `noLabels` | No annotated items reach this block. | Nenhum item anotado chega a este bloco. |
| `noMeasureSet` | Draw the measure set first. | Defina primeiro o measure set. |
| `phone` | Create splits on a larger screen. | Crie splits em uma tela maior. |

## 9. Tokens

Part colours: train `--accent`, val `--teal-400`, test `--violet-400` (existing primitives, also named
in text everywhere); warning cells `--warning` icon on `--warning-soft`; leak alert `--danger-soft` with
`--danger` icon; preview aside `--bg-surface-2`, `--radius-md`; dimmed preview while calculating uses
`--text-2` text, not opacity (C4); numbers tabular `--font-mono`; sticky summary `--z-sticky`. No new
token.

## 10. Delivery

Slice **S4** ([11-delivery-plan.md](../11-delivery-plan.md) §2): Split with groups (activelabel `datasets/`,
test = measure set, group warning, inheritance of train and val), together with traditional Train. S4 is
planned in PR-sized steps from this spec when it starts. The API contract is written per slice, like
[13-slice1-contracts.md](../13-slice1-contracts.md); endpoints (a dry-run preview, the leak pairs list, split
runs and members) are in [10-project-pipeline.md](../10-project-pipeline.md) §3.12 and §6. Members keep the
**label snapshot hash** of each item, not a revision number (10 §2.8).

## 11. Review checklist

- [ ] Common checks of [12-ui-conventions.md](../12-ui-conventions.md) (words, states, verbs, tokens).
- [ ] Defaults give test = measure set and train/val from the rest with seed 42; the same options twice give the same parts.
- [ ] A class with 3 objects: the table lists it first and warns where it is missing.
- [ ] Two frames of one video never land in train and test without the gap warning.
- [ ] Annotate 20 more images, create split v2 from split v1: test identical (measure set unchanged), 20 new in train/val.
- [ ] Leak with a planted copy: alert, the pair dialog shows both images and the distance.
- [ ] Delete an image held by a split: Incomplete badge, Train refuses it.

## 12. Open questions

**Answers (2026-12-26).** Working proposals, open to review, unless a decision is named.

- **Q1** Start from the **latest split of this block**: train and val are inherited; the test part is always
  the measure set. None is one click away.
- **Q2** **Human, corrected and confirmed** labels only; pre-annotations never; batch-accepted labels only when
  the batch was marked "Also use as examples".
- **Q3** **Open Train** goes to the linked traditional Train block; the canvas link decides the input.
- **Q4** **Export dataset is a button on the split row** (an action, decision 25), with one export code path.

No question specific to this screen stays open.
