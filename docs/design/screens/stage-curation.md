# Screen spec — Curation stages (Quality, Duplicates, Outliers, Label check, Class balance, Review)

Status: **draft for review** (issue #173, pipeline redesign M0). Prepared with AI assistance; every
decision here needs review before it becomes binding. It refines
[10-project-pipeline.md](../10-project-pipeline.md) §2.5 (item states and removal), §3.4–§3.9 (curation
blocks and Review) and §7.2. Decisions 5, 14, 16 and 17 of §0 are binding: removing an image removes its
annotations; manual review by default plus an optional rule that may only **ignore**.

The header, stage switcher, run controls, Settings and **Runs and files** tabs are the stage screen frame
of [stage-data.md](stage-data.md) §3. Source abbreviations (**CL**, `CL:JS/`, **AL**, `AL:JS/`) as defined
there.

Routes: `/p/:pid/blocks/:bid/findings` (a check block) and `/p/:pid/blocks/:bid/review` (Review).

## 0. Consolidation (2026-12-26)

After three rounds of panel review the pipeline spec was consolidated ([10](../10-project-pipeline.md) §0 decisions 22–29, [11](../11-delivery-plan.md), [12](../12-ui-conventions.md)). Where this spec disagrees with the points below, the points below win; the main contradictions are also fixed in place.

- **Class balance is a view**, opened by a button (decision 25), not a block. Outliers and Label check come
  later; slice 2 ships Review images with manual actions, slice 3 the checks ([11](../11-delivery-plan.md)).
- **Bulk "Keep the best of every group, ignore the rest (N images)"** on Duplicates and Review images, with a
  preview, one action row and Undo; a measure image is kept when a group mixes measure and other images
  ([10](../10-project-pipeline.md) §3.5).
- **Rule-based ignore** is restricted to unusable, blurry, exact and near duplicates (except the kept image);
  never outliers or label-check findings; off by default (10 §3.9).
- Label-check findings from a model that trained on the checked labels are tagged **in sample** (10 §3.7).
- Words follow decision 27: **Ignore / Ignorar**, **Dismiss / Dispensar**, **Delete for good / Apagar de vez**.
- The human block is named **Review images / Revisar imagens** (decision 28).

## 1. What exists today

Nothing on screen: no findings, item states or curation backend. Import computes dhash groups
(`media/similarity.py`, `nearDuplicateDistance` in the import form), shown nowhere. The old "Data quality"
placeholder page is retired (pipeline §8). Audit findings that apply to the grid: D1, D2 (tiles,
skeletons), C3 (selected tile needs an accent outline), I2 as amended by the second opinion (number is the
primary control, slider optional).

## 2. Goals and personas

**Goal:** see what is wrong with the data, one check per stage, and decide per image in one Review grid,
with CL's tiles, thresholds read on the fly, a reversible Ignore and an honest delete preview.

| Persona | Need | Answer |
|---|---|---|
| Newcomer | "Which images are bad?" | Tiles with counts and one plain sentence each; Review shows all of them in one grid |
| Data scientist | Tune limits without re-measuring | Number fields (+ slider) with live counts and histograms; thresholds apply when read (CL, AL) |
| Annotation lead | Keep one image of each duplicate group | Group cards with the kept image and the reason (AL keep rank), **Keep this one**, **Ignore the others** |
| Careful user | Never lose data by mistake | Ignore is reversible and undoable; Delete for good always shows its impact first |

## 3. Patterns mirrored

| Source | What we take | Deviation and why |
|---|---|---|
| CL Curation (`docs/UX.md` §3.3 Curation paragraph; `CL:JS/components/curation/curation.js`, `curation-state.js`, `curation-tiles.js`) | Order head → tiles → map → active-check panel → selection line → sticky action bar → grid; tiles as `aria-pressed` buttons with icon, count, label, "find" line and share bar; "Not run" / "Running" | Split across stages (decision 16): each check stage shows its own tiles; Review shows every upstream tile |
| CL health limits (`curation-state.js` DEFAULT_LIMITS, `ml/curation/health.py`, `curation-lists.js`) | Defaults and ranges: short side 64 (16–512), aspect 4 (1.5–10), contrast 0.02 (0–0.2), dark 0.08, bright 0.92, sharpness 25 (0–300); live line "Sharpness below 25: 6 images"; 350 ms debounce | Number field first, slider beside it (second opinion on I2) |
| AL thresholds (`AL:JS/curation/*`, `curation/checks/quality.py`) | Histograms with a dashed limit line, "Finds {n} images", contradictory limits refused, relative blur, info-only kinds (Small, Grayscale) | — |
| CL groups (`curation-groups.js`, `data/groups.py`, `ml/curation/duplicates.py`) | Duplicates cosine 0.95, Similar band from 0.90; card with up to 6 thumbnails, "Stays" chip, "and N more", **Hide the others** | Kept image chosen by AL keep rank, not CL's role order (CL has no roles of "kept to measure" here) |
| AL keep rank (`curation/checks/issues.py` `_keep_rank`, `AL:JS/curation/curation_groups.js`) | **Keep this one**, "Kept: {reason}" (more annotated objects, fewer quality problems, highest resolution, sharpest, tie on id, chosen by a person), `kept_by_hand` re-applied on every run | — |
| CL action bar (`curation-actions.js`, `curation-bar-menus.js`) | `role=toolbar`: × Clear, **Label N** → here **Open in Annotate**, View images, More, **Ignore N ▾** with reasons Duplicate / Blurry / Unusable / Off topic / Other, Restore N; disabled items stay with the reason; no confirm on Ignore | Adds Move to trash and Delete for good (CL keeps them in Data; one bar here, decision 5) |
| AL delete impact (`web/api/data/images.py`, `web/core/dataset_usage.py`) and CL delete radios (`ui.data.remove.*`) | Radios Move to trash / Delete for good; lines on versions left incomplete, runs that cannot be repeated, models kept | — |
| CL map (`curation-map.js`, `map-*.js`, `ml/curation/projection.py`, `clusters.py`), regions, gallery, text search | Select / Box / Lasso / Pan, Colour by, Show clusters, cluster list as keyboard alternative, regions as saved selections, gallery dialog, SigLIP 2 text search | Colour by Class / Task / State (no CL roles); map only in Review, Duplicates and Outliers |
| CL mislabels (`ml/curation/label_check.py`) and geometry (`labeling/checks/`, `geometry-strip.js`) | "Labeled {label}, suggested {suggested}" with 3 neighbours; geometry kinds with **Fix** and **Ignore this** | AL object checks (missing, spurious, wrong class) added when a model is linked |
| AL distributions (`curation/checks/distributions.py`, `curation/similarity/class_pairs.py`) | Per-class counts, objects per image, box sizes, confused class pairs | CL has no balance report |

## 4. Layout

### 4.1 Check stage screen (Quality shown; others in §4.3)

Work tabs: **Findings** (default) · Settings · Runs and files.

```
┌ frame: ‹ Canvas  [Quality ▾]  ● Up to date · 1,240 checked · 61 flagged              [Run block ▾] ┐
├────────────────────────────────────────────────────────────────────────────────────────────────────┤
│ Scope [All tasks ▾]                                                     ☐ Only with findings       │
│ [⚠ Unusable 2] [◇ Odd shape 9] [☀ Dark or bright 14] [≈ Blurry 36]   Small (info) 4  Grayscale 0  │ tiles
├──────────────────────────────────────┬─────────────────────────────────────────────────────────────┤
│ Blurry — Very little detail          │ ┌──┐┌──┐┌──┐┌──┐┌──┐┌──┐  grid of flagged images            │
│ Sharpness below [ 25 ] ──●────────   │ │  ││  ││  ││  ││  ││  │  tile: thumb, "Blurry 12.4",        │
│ ▁▂▅█▇▅▃▂▁ ┊ (histogram, dashed limit)│ └──┘└──┘└──┘└──┘└──┘└──┘  state chip if ignored             │
│ Sharpness below 25: 36 images        │                                                             │
│ ☑ Also relative to the project       │ Showing 1–48 of 36 … ‹ Previous  Next ›                     │
│ Thresholds apply when read: no new   │                                                             │
│ measuring. [Restore defaults]        │                                                             │
├──────────────────────────────────────┴─────────────────────────────────────────────────────────────┤
│ action bar (sticky, when something is selected): × · 6 selected · Open in Annotate · View · More ▾ │
│ · Ignore  6 ▾ · Move to trash · Delete for good…                                                   │
```

- Left panel (`--inspector-w`): title and "find" line of the active tile, its limits (number + slider +
  histogram + live count), **Restore defaults**. Changing a limit re-reads findings (debounced 350 ms) and
  never makes the block stale (pipeline §5.2); the limits are stored with the block as read-time settings.
- The selection and action bar are the same component as Review (§4.2), so a check screen can act at once
  (CL acts in Curation); Review is where checks are combined and marked reviewed (Q1).

### 4.2 Review screen (human stage)

Work tabs: **Review** (default) · **Ignored** · **Trash** · Settings · Runs and files.

```
┌ frame: ‹ Canvas  [Review ▾]  ◐ Waiting for people · 84 to review                  [Mark reviewed] ┐
├─────────────────────────────────────────────────────────────────────────────────────────────────────┤
│ Scope [All tasks ▾]  [Search the images by description        ] [SigLIP 2 ▾]                        │
│ [Leaks 3][Duplicates 12][Similar 40][Possible mislabels 7][Unusable 2][Odd shape 9][Dark or bright 14]│
│ [Blurry 36][Outliers 11][Geometry issues 5][Ignored  22]               tiles from linked findings   │
├───────────────────────────────────────────────┬─────────────────────────────────────────────────────┤
│ similarity map (dots by Class/Task/State)     │ Clusters: Cluster 3 · 41 images · mostly Crack       │
│  [V][B][L][H]  Colour by [Class ▾]  ☑ Clusters │ Regions: ☐ Region 1 (12) ⋯   ☐ Night shots (40) ⋯    │
├───────────────────────────────────────────────┴─────────────────────────────────────────────────────┤
│ Duplicates — Near-copies of each other      ← active-check panel (aria-live)                        │
│ ┌ 3 near-copies ──────────────────────────────────────────────────────────────────────────────────┐ │
│ │ [img Kept] [img Keep this one] [img Keep this one]   ✓ Kept: Has more annotated objects         │ │
│ │ [Select group] [Ignore  the others]                                                              │ │
│ └──────────────────────────────────────────────────────────────────────────────────────────────────┘ │
│ 11 selected: 9 labeled, 2 unlabeled; 2 classes.                         (role=status)               │
│ action bar …                                                                                        │
│ grid of the selection (cursor paged)                                                                │
```

- Tiles come from every `findings` input linked to Review; one with no run reads **Not run** + "Run
  {block}" link. Order follows CL (danger, warn, info, neutral) with Outliers and Geometry after Blurry.
- **Ignored** tab: CL `curation-excluded.js` (pages of 50, reason per row: "Ignored as: Blurry",
  "Ignored by the rule: Blurry", "Ignored by hand"), Select all, **Restore N**.
- **Trash** tab: the Data trash list scoped to the Review's input items, Restore / Delete selected for good.
- **Rule** banner when `auto_ignore` is on (decision 17): "The rule ignored {n} images ({kinds}). They keep
  their annotations." + **Show them** + **Restore all**.

### 4.3 The other check stages

| Stage | Tiles | Panel | Grid / list |
|---|---|---|---|
| Duplicates | Identical copies, Duplicates, Similar, Leaks (when a dataset version exists), pHash pairs (optional) | Cosine [0.95], similar from [0.90], pHash distance [6]; "Embed the images" + weights consent when no embeddings | Group cards (8 per page, "Show {n} more"), map |
| Outliers | Far from every example, Import drift (per task), Low uniqueness | Share cap [10 %], IQR [3] | List sorted by score with score text, map with outliers ringed |
| Label check | Possible mislabels, Missing objects, Spurious objects, Wrong class, Geometry issues (tiny, duplicate IoU > 0.9, inside, self-intersection, islands) | "Geometry only: link a model to check objects." when no `model` input (warning `label_check_geometry_only`) | Rows "Labeled Crack, suggested Hail" + 3 neighbours; geometry rows "Bolt: very small, 0.02 % of the image (limit 0.05 %)." with **Fix** (opens Annotate at that object) and **Ignore this** |
| Class balance | none (report only) | — | Bars per class (images and objects), objects per image, box sizes, confused class pairs; every count is a link to a filtered grid (CL principle 2); each chart has a table toggle |

### 4.4 Tablet and phone

- ≥ 1440 px: tiles in one row, map fills the height (min 480 px) with a 22 rem side column (CL).
  1100–1439: map and side column 3:2. 640–1099: stacked, map square ≤ 640 px; limits panel above the grid.
- Phone (pipeline §7.4 keeps the review grid on phones): tiles wrap as chips, map Select tool only, regions
  listed not drawn, action bar `[×] 3 selected · Ignore ▾ · ⋯`, 44 px targets, limits as a bottom sheet.

## 5. States

| State | What shows |
|---|---|
| Check never run | "This check has not run yet." + Run block; tiles say **Not run** |
| Running | Tiles `aria-busy`, "Checking the images: {done} of {total}." (CL), previous findings stay visible with "From the previous run" |
| Needs embeddings | "Embed the images to use this check." + **Embed the images** → consent dialog "Download and embed" with size and licence |
| Not enough data | Mislabels: "Needs at least two classes with three groups of images each." Map: "The map needs at least 20 images." |
| Nothing found | "Nothing found." + the reason ("No two images reach a cosine similarity of 0.95…") |
| Selection empty | "Nothing selected. Pick a cluster or draw on the map, or open a check:" + links "Blurry (36)"… |
| Review waiting | Frame chip "Waiting for people · {n} to review"; downstream stages wait (pipeline §5.3) |
| Reviewed | Chip "Up to date"; new items or findings make it stale again with "{n} new images to review" |
| Busy | Actions refused while a run uses the items: reason + Open Activity |

## 6. Interactions

1. **Tune a limit**: type or drag; count, histogram line and grid update; Restore defaults appears when
   changed. Contradictory limits: "The limits contradict each other: “{low}” must not be above “{high}”."
2. **Select**: click a tile (selects its images), a group, a cluster, a region, a text search result, or
   tiles in the grid (click, Ctrl/Cmd toggle, Shift range). Scope change: "{n} images outside the scope left
   the selection."
3. **Ignore** (menu with reasons, no confirm, CL): toast "{n} images ignored." + Undo (5 s). Annotations
   are kept and hidden from learning, counts and splits.
4. **Keep this one / Ignore the others** (groups): Keep this one records `kept_by_hand` and moves the
   "Kept" chip; Ignore the others ignores all but the kept image with reason Duplicate (hint "The other
   images of the group leave learning and splits. They keep their annotations and can be restored.").
5. **Ignore** a finding (per image and check, Q2): the image leaves that tile; listed under "Ignored ({n})"
   in the panel with Restore.
6. **Move to trash** and **Delete for good**: one dialog (§6.4).
7. **Mark reviewed** (Review): confirms only when images in danger tiles were never looked at: "{n} images
   in Leaks or Unusable were not opened. Mark reviewed anyway?"; output = active items left.

### 6.4 Delete dialog (shared with Data)

```
Delete 6 images?
(•) Move to trash          The images leave the project but keep their annotations. You can restore them
                           from the trash.
( ) Delete for good        Deletes the images with their annotations, suggestions, findings and, when no
                           other project uses them, the files, thumbnails and embeddings.
    The split versions v3, v4 hold 2 of them and are left incomplete: they can no longer be used to train
    or export. Runs #7, #9 used these versions and cannot be repeated; they stay in the list.
    Models m2, m3 are kept and keep working.          This cannot be undone.
                                              [Cancel]   [Move 6 images to the trash]
```

The impact lines come from `delete-impact` (AL) and load when the dialog opens (skeleton line meanwhile).
The button names the choice and the count; Cancel has focus. Delete for good runs in chunks with "Deleting…
{done} of {total}".

## 7. Keyboard and screen reader

- Tiles: buttons with `aria-pressed`; group reads "Duplicates, 12 groups, 40 images".
- Grid: listbox as in [stage-data.md](stage-data.md) §8; Space toggles, Enter opens the lightbox.
- Map (focus inside): V select, B box, L lasso, H or hold Space pan, 0 fit, + / − zoom, C clusters, ? help,
  Esc (close list → discard draft → clear selection). Cluster list is the non-pointer path: Tab reaches it,
  arrows move, Enter selects; name "Cluster 3, 41 images, mostly Crack (82 % of the labeled ones)".
- Gallery: arrows, PgUp/PgDn, Space, Enter, `[` `]` previous/next group, Esc back.
- Action bar `role=toolbar`, "Actions on the selection"; × has `aria-keyshortcuts="Escape"`.
- Charts in Class balance: `role=img` with a summary label and a "View as a table" toggle.
- Live regions: active panel `aria-live=polite`; selection line `role=status`; progress announced at
  start, 25 % steps, end (#166).

## 8. Copy (en / pt)

Keys under `curation.*` in `frontend/src/common/curation/i18n` (shared view) and each block's
`blocks/<id>/i18n`. pt per CL glossary and decision 27: **Ignore = "Ignorar"**, dropping a finding
is **Dismiss = "Dispensar"**, **Delete for good = "Apagar de vez"**; "Excluir" never appears
([12-ui-conventions.md](../12-ui-conventions.md) §1.4). pt keeps cluster, embedding, pHash.

| Key | en | pt |
|---|---|---|
| `tile.leaks` | Leaks | Vazamentos |
| `tile.duplicates` | Duplicates | Duplicatas |
| `tile.similar` | Similar | Parecidas |
| `tile.mislabels` | Possible mislabels | Possíveis rótulos errados |
| `tile.unusable` | Unusable | Inutilizáveis |
| `tile.odd` | Odd shape | Formato estranho |
| `tile.exposure` | Dark or bright | Escuras ou claras |
| `tile.blurry` | Blurry | Borradas |
| `tile.outliers` | Outliers | Outliers |
| `tile.geometry` | Geometry issues | Problemas de geometria |
| `tile.ignored` | Ignored | Ignoradas |
| `find.duplicates` | Near-copies of each other | Quase cópias umas das outras |
| `find.blurry` | Very little detail | Muito pouco detalhe |
| `find.outliers` | Far from every other image | Longe de todas as outras imagens |
| `tile.notRun` | Not run | Não executada |
| `limit.count` | {limit}: {count, plural, one {# image} other {# images}} | {limit}: {count, plural, one {# imagem} other {# imagens}} |
| `limit.readTime` | Thresholds apply when read: nothing is measured again. | Os limites valem na leitura: nada é medido de novo. |
| `limit.restore` | Restore defaults | Restaurar padrões |
| `limit.contradict` | The limits contradict each other: “{low}” must not be above “{high}”. | Os limites se contradizem: “{low}” não pode ficar acima de “{high}”. |
| `group.kept` | Kept: {reason} | Mantida: {reason} |
| `group.keepThis` | Keep this one | Manter esta |
| `group.ignoreOthers` | Ignore the others | Ignorar as outras |
| `keep.objects` | Has more annotated objects | Tem mais objetos anotados |
| `keep.fewerProblems` | Has fewer quality problems | Tem menos problemas de qualidade |
| `keep.area` | Has the highest resolution | Tem a maior resolução |
| `keep.sharpness` | Is the sharpest | É a mais nítida |
| `keep.manual` | Chosen by a person | Escolhida por uma pessoa |
| `mislabel.row` | Labeled {label}, suggested {suggested} | Rotulada {label}, sugerida {suggested} |
| `bar.label` | Actions on the selection | Ações sobre a seleção |
| `bar.openAnnotate` | Open in Annotate | Abrir em Anotar |
| `bar.ignore` | Ignore {count} | Ignorar {count} |
| `bar.ignoreHelp` | Left out of learning, counts and splits; can be restored. | Fica fora do aprendizado, das contagens e das divisões; pode ser restaurada. |
| `reason.duplicate` / `blurry` / `unusable` / `offTopic` / `other` | Duplicate / Blurry / Unusable / Off topic / Other | Duplicata / Borrada / Inutilizável / Fora do tema / Outro |
| `bar.restore` | Restore {count} | Restaurar {count} |
| `bar.ignore` | Dismiss this finding | Dispensar este achado |
| `toast.ignored` | {count, plural, one {# image ignored.} other {# images ignored.}} | {count, plural, one {# imagem ignorada.} other {# imagens ignoradas.}} |
| `delete.title` | Delete {count, plural, one {# image} other {# images}}? | Apagar {count, plural, one {# imagem} other {# imagens}}? |
| `delete.trash` | Move to trash | Mover para a lixeira |
| `delete.trashHint` | The images leave the project but keep their annotations. You can restore them from the trash. | As imagens saem do projeto, mas mantêm as anotações. Você pode restaurá-las da lixeira. |
| `delete.forGood` | Delete for good | Apagar definitivamente |
| `delete.forGoodHint` | Deletes the images with their annotations, suggestions, findings and, when no other project uses them, the files, thumbnails and embeddings. | Apaga as imagens com as anotações, sugestões, achados e, quando nenhum outro projeto as usa, os arquivos, miniaturas e embeddings. |
| `delete.versions` | The split versions {versions} hold {n} of them and are left incomplete: they can no longer be used to train or export. | As versões de divisão {versions} contêm {n} delas e ficam incompletas: não podem mais ser usadas para treinar ou exportar. |
| `delete.runs` | Runs {runs} used these versions and cannot be repeated; they stay in the list. | As execuções {runs} usaram essas versões e não podem ser repetidas; continuam na lista. |
| `delete.models` | Models {models} are kept and keep working. | Os modelos {models} são mantidos e continuam funcionando. |
| `delete.final` | This cannot be undone. | Isso não pode ser desfeito. |
| `rule.banner` | The rule ignored {count} images ({kinds}). They keep their annotations. | A regra ignorou {count} imagens ({kinds}). Elas mantêm as anotações. |
| `review.mark` | Mark reviewed | Marcar como revisada |
| `review.unopened` | {count} images in Leaks or Unusable were not opened. Mark reviewed anyway? | {count} imagens em Vazamentos ou Inutilizáveis não foram abertas. Marcar como revisada mesmo assim? |
| `embed.needed` | Embed the images to use this check. | Calcule os embeddings das imagens para usar esta verificação. |
| `nothing` | Nothing found. | Nada encontrado. |

## 9. Tokens

Tile tones `--danger/-soft`, `--warning/-soft`, `--info/-soft`, neutral `--bg-surface-2`; pressed tile
`--accent` outline (C3); share bar `--accent` on `--bg-surface-2`; histogram bars `--text-muted`, limit
line `--text` dashed; map dots use class colours from data, ignored dots as rings with `--text-muted`;
action bar `--z-sticky`, `--shadow-popover`; delete button `--danger`. Charts follow the `dataviz` method:
one hue per series, never colour alone. No new token.

## 10. Backend needs

| Need | Pipeline item |
|---|---|
| `findings` table, read-time thresholds, histograms per measure | M3 #19 |
| Item states, removal listeners, delete impact, trash list and restore | M3 #17 |
| Embeddings cache and extractor worker with weights consent | M5 #25 |
| Quality, Duplicates (groups, similar, pHash, keep rank, `kept_by_hand`, leaks), Outliers, Label check, Class balance blocks | M5 #26–#30 |
| Review actions (ignore, restore, keep, dismiss finding), `auto_ignore` param, Mark reviewed | M5 #31 |
| Map projection and clusters, regions, text search (CL `projection.py`, `clusters.py`, `regions.py`, `ml/search/`) | M5 #31 (view data), new endpoints under `blocks/review/routes.py` |
| Findings list per block run: `GET /blocks/{bid}/findings?kind=&limits=&cursor=` and `/summary` | M5 #26–#30 |

## 11. Pull requests

| # | Content | Depends on |
|---|---|---|
| F1 | Shared curation view: tiles, active panel, selection line, grid with finding chips | M3 #19 |
| F2 | Action bar: ignore with reasons + Undo, restore, keep, dismiss, Open in Annotate | M5 #31 |
| F3 | Delete dialog (trash / for good + impact) and Trash tab, reused by Data | M3 #17 |
| F4 | Quality screen: limits with number, slider, histogram, live counts | M5 #26 |
| F5 | Duplicates screen: group cards, keep rank, similar band, embed consent | M5 #27 |
| F6 | Outliers and Class balance screens (charts with table alternative) | M5 #28, #30 |
| F7 | Label check screen: mislabels, object checks, geometry with Fix / Ignore | M5 #29 |
| F8 | Review screen: combined tiles, Ignored tab, rule banner, Mark reviewed | F1–F3, M5 #31 |
| F9 | Similarity map, cluster list, regions, gallery, text search | M5 #31 view data |

## 12. Reviewer checklist

- [ ] Common checklist of workflow-editor §11.
- [ ] Change "Sharpness below" from 25 to 50: count and grid change, block stays Up to date.
- [ ] Ignore 5 blurry images, Undo, ignore again; Ignored tab lists the reason; annotations still there.
- [ ] Duplicate group: Keep this one moves the chip, survives a re-run of Duplicates.
- [ ] Delete for good an image used by a split version: the dialog names the version; the version shows
      "Incomplete" afterwards.
- [ ] Map reachable without a pointer (cluster list); everything on the map also in text.
- [ ] Phone: select from tiles, ignore, restore; no sideways scroll at 375 px.
- [ ] The rule (`auto_ignore`) only ignores and its banner restores everything it did.

## 13. Open questions

**Answers (2026-12-26).** Working proposals, open to review, unless a decision is named.

- **Q1** **The same action bar** on check screens and in Review images; Mark reviewed only in Review images.
- **Q2** **Yes**, Dismiss a finding per image and check, reversible, kept across re-runs.
- **Q3** Settled by decision 27: **"Ignorar"** for Ignore, **"Dispensar"** for a finding, **"Apagar de vez"**
  for deleting.
- **Q4** Ignore **without a dialog**, with a 5 s Undo toast (it is reversible).
- **Q5** **PCA and k-means first**; UMAP and HDBSCAN only after dependency approval.

No question specific to this screen stays open.
