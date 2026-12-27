# Screen spec — Train block screen (type, family, kind; run config; model card, versions, promote, advice)

Status: **draft for review** (issue #173). Prepared with AI assistance; every
decision here needs review before it becomes binding. It refines
[10-project-pipeline.md](../10-project-pipeline.md) §2.1 (model version), §3.13 (Train), §3.18
(validity), §5.5 (retraining re-runs Train), §6.3 (remove rules) and §10 (licences). Decisions 8, 9, 10,
14, 16, 19 and 20 of §0 are binding: training chosen by **type** (traditional = activelabel with splits;
foundation = CL), then family and kind; retraining re-runs this block; Ultralytics YOLO behind a licence
acceptance.

The header, block switcher, run controls, **Parameters** and **Runs and files** tabs are the block screen frame
of [stage-data.md](stage-data.md) §3. Source abbreviations (**CL**, `CL:JS/`, **AL**, `AL:JS/`) as defined
there. The Evaluate block (pipeline §3.14) has its own spec, [stage-evaluate.md](stage-evaluate.md); this screen shows
only what a run measures itself.

Routes ([12](../12-ui-conventions.md) §5): `/p/:pid/blocks/:bid/train` (default), `/versions`, `/parameters` and
`/files` (frame tabs; Runs and files carries the Train columns, no separate Runs tab); `?run=` and
`?version=m8` select a run or a version.

## 0. Consolidation (2026-12-26)

After three rounds of panel review the pipeline spec was consolidated ([10](../10-project-pipeline.md) §0 decisions 22–29, [11](../11-delivery-plan.md), [12](../12-ui-conventions.md)). Where this spec disagrees with the points below, the points below win; the main contradictions are also fixed in place.

- **One tile, two block types:** the Train tile asks the type when dropped, **Foundation preselected**
  (decisions 9, 22). Foundation takes `items`, traditional a `dataset` from Split; ports are static, so
  a wrong link is a port mismatch on the canvas ([10](../10-project-pipeline.md) §3.13).
- **The first version becomes current**; later versions are candidates, made current by hand with the paired
  verdict shown, never gating.
- Every run freezes a **training snapshot** when queued; the model card shows "N labels accepted in batch are not
  used".
- Models are measured on the **measure set**; the test part of a split is the measure set.
- **Export model** is a button on the version that writes an action row (decision 25), not a block.
- Run label **Start training / Iniciar treino**; tabs **Train · Versions · Parameters · Runs and files**.
- Weights consent and licence prompts also appear in the **plan preview**. Ultralytics stays off until the legal
  check (decision 20).
- Foundation (memory, matching) ships in slice 2, traditional in slice 4 ([11](../11-delivery-plan.md)).

## 1. What exists today

No training. Models can be **imported** (`models/`, the model picker of
[model-picker.md](model-picker.md)) and used by Detect / Classify in the item graph; the `models` table has
no status, parent or card. The old "Train" and "Models" placeholders are retired; audit G1 (Models says "No
models yet" while one is used) is solved by listing imported models in Versions as source "Imported".

## 2. Goals and personas

**Goal:** choose what to train in three plain steps, start it with honest defaults, watch it, and decide
which version becomes current with an interval and a verdict, never automatically.

| Persona | Need | Answer |
|---|---|---|
| Newcomer | "Train something good" | Brief start: "Learns from 320 examples with DINOv2 memory, the recommended choice." + one button (CL `train-brief.js`) |
| Data scientist | Foundation first, traditional later | Type switch with the advice hint saying when (CL `advice.py`); lineage shows the switch |
| ML engineer | Full control of a traditional run | AL run config: start, optimiser, scheduler, EMA, AMP, imbalance, augmentation with preview, tiling, replicas, Review step |
| Careful user | Promote only what is better | Versions with metric, 95 % interval and n; Compare verdict; Make current is manual |

## 3. Patterns mirrored

| Source | What we take | Deviation and why |
|---|---|---|
| CL Models page (`CL:JS/pages/models.js`; `docs/UX.md` §4.2) | Tabs Train / Versions in the URL (runs live in Runs and files), last tab remembered | Inside the block frame; type is a step here (CL keeps it in the top bar) |
| CL family chooser (`model-picker.js`, `family-card.js`, `shell/families.js`; `ml/catalog/families.py`, `ml/families/<id>/manifest.json`) | Three always-visible steps Family → Size → Parameters with a summary crumb, Reset to defaults; groups (DINO, CLIP-like, Distilled, Efficient CNNs, Domain, Other) when ≥ 6 families; Way filter "Learns from examples / Fine-tuning"; row with at most two badges, one approach line, meta "22 to 86 M parameters · Apache-2.0 · Proven method", licence chips, disabled reasons with Install | Way filter is the **kind** step for foundation (decision 9); for traditional the kind is AL's start |
| AL New run (`AL:JS/training/new_run*.js`, `review_step.js`; `training/catalog/types.py` COMMON_PARAMS, `training/runs/config.py`) | Families by package (torchvision, timm, smp, Hugging Face, Ultralytics), architecture, variant, summary box; Start Transfer / Fine-tuning (backbone lr × 0.1) / From scratch; modes Single / Grid / Random / Replicas; defaults epochs 10, batch 8, lr 0.001, adamw, cosine, AMP auto, seed 42, augmentation light; imbalance options; augmentation preview; "Switching to {model}:" list; Review step with config.yaml and estimate | A full-screen tab instead of a dialog (decision 16); dataset and fold come from the input link |
| CL param form (`param-form.js`) | Schema form, "More options", "Default: {value}" when changed, only changed values sent, device chosen by the server | Same component for AL params (one schema form, [workflow-editor.md](workflow-editor.md) §6.1) |
| AL licence (`AL:JS/training/licence.js`, `training/environment/licences.py`) | Ultralytics listed, disabled until accepted; dialog with the four paragraphs, link, checkbox gating "Accept the license", per-workspace with date | Copy names this app; legal check still pending (decision 20) |
| CL weights consent (`learn-consent.js`, `ml/catalog/weights.py`) | "Download the model weights?", licence, "Kept by the app and shared by every project.", "Your images are never uploaded anywhere." | Adds the **size** (server already sends bytes; CL shows none) |
| CL progress (`train-panel.js`, `run-detail.js`, `run-chart.js`, `runs-feed.js`) | "Training: epoch {done} of {total} at most.", ETA after the first epoch, Cancel, **Stop and keep the best epoch**, tiles, two charts with "View as a table", step list for step-based families | — |
| AL progress extras (`training/run_log.js`, `run_curves.js`, `training/runs/quality.py`, `metric_ci.js`) | Log viewer, keyboard-readable charts, quality alerts badge and list, 95 % CI by bootstrap with its note, Resume from checkpoint | — |
| CL versions (`version-list.js`, `version-card.js`, `version-actions.js`) | Banner about the current version, table with metric + interval + n, card sections, Make current dialog, Delete impact, note ≤ 300 chars | Statuses and parent follow pipeline §2.1 (CL keeps only "current"), Q1 |
| CL compare (`compare-panel.js`, `compare-verdict.js`; `ml/measure/compare.py`) | Paired group bootstrap (1000, seed 0, 95 %), verdict strip "{b} is better than {a}" / "No clear difference…" / "{b} is worse…" / "Not enough data", difference line, "The verdict never makes a version current: only you do that." | Shown inside Make current too, Q2 |
| CL advice and auto-learn (`ml/learning/advice.py`, `auto-learn-row.js`, `ml/learning/auto_learn.py`) | Advice line "Every class has about 50 examples and the last two memory versions showed no clear difference."; "Learn again on its own" row, off, 5–1000 default 20 | Advice also suggests a **traditional** model, which needs a Split (pipeline §3.13) |

## 4. Layout

Work tabs: **Train** · **Versions** · **Parameters** · **Runs and files**. Parameters holds the same schema
form as the Train tab; Runs and files lists block runs with sizes (checkpoints in tmp, weights in output,
decision 12) and, for Train, the run columns of §4.2.

### 4.1 Desktop (≥ 1024 px): Train

```
┌ frame: ‹ Canvas  [Train: detector ▾]  ● Up to date · m7 current · mAP50 0.71 (0.68–0.74) on 118 images, 14 groups ┐
├──────────────────────────────────────────────────────────────────┬──────────────────────────────────┤
│ Detection › Traditional › torchvision › RetinaNet › ResNet-50    │ This run                          │
│                                          [Reset to defaults]     │ Input  split v4 from Split ▾     │
│ 1 Type    Traditional (chosen when the block was added)          │        (latest) · train 826 ·    │
│           To train a foundation model, add another Train block   │        val 236 · test 118 (measure)│
│ 2 Family  [All packages ▾]                                        │ Objects per class                 │
│           (•) RetinaNet  ✓ Recommended   torchvision · BSD-3     │  ■ Crack 412  ■ Hail 128  …       │
│           ( ) RT-DETR    Hugging Face · Apache-2.0                │ Measured on the measure set       │
│           ( ) YOLOv8     (locked) License AGPL-3.0: read and accept…    │ (118 images).                     │
│   Size    (•) ResNet-50 · 34 M parameters  ( ) ResNet-101 · 53 M  │ It may take up to about 40 min   │
│ 3 Kind    (•) Fine-tuning  ( ) Transfer learning  ( ) From scratch│ (earlier runs of this project).  │
│ 4 Run     Mode [Single run ▾]  Epochs [10]  Batch [8]  lr [0.001] │ ⓘ Advice: …                       │
│           Selection metric [mAP50-95 ▾]                           │ Learn again on its own  ○ Off     │
│           ▸ More options (+2 changed)  ▸ Augmentation: light      │                                  │
│           ▸ Imbalance  ▸ Tiling                                   │           [Review and start]     │
└──────────────────────────────────────────────────────────────────┴──────────────────────────────────┘
```

- **Type** (decision 9): asked when the Train tile is dropped on the canvas, **Foundation preselected**
  (decision 22). The two types are two block types with static ports (foundation takes `items`, traditional a
  `dataset` from Split), so a wrong link is a port mismatch on the canvas; the type is shown here read-only
  (Q3). The wireframe above shows a traditional block.
- **Family**: foundation = CL rows (groups, Way filter, badges, licence chips, disabled reasons such as
  "Needs at least 2 classes with {per_class} examples each (so far {ready})."); traditional = AL catalogue
  filtered by the project's annotation type, grouped by package, Ultralytics last with its licence row.
- **Kind**: foundation = CL approach (memory, matching, finetune with LoRA where offered, normal_only,
  derived), shown as the Way filter; traditional = AL start with help (`tr.start_*_help`); a model without
  pretrained weights forces From scratch with the reason.
- **Run**: schema form; traditional adds mode (Single, Replicas; Grid and Random in a later PR, Q4),
  selection metric (AL defaults per task), More options (optimiser, weight decay, scheduler, warm-up, EMA,
  AMP, grad clip, patience, seed, deterministic), Imbalance (class weights, sampling, loss; the
  double-compensation warning), Augmentation (levels, custom techniques, **Show examples** preview), Tiling
  (detection and instance only). Foundation params per manifest (epochs 30, LoRA rank 8, image 224…).
- **This run** column (CL): input with a version select (latest by default, older pinned), examples per
  class, measure set line, estimate from earlier runs, advice, auto-learn row; sticky footer with the primary.
- **Review and start** (traditional): AL Review step in place: table of each run's key values with
  "(default)" marks, warnings or "Nothing to check before starting.", training environment status, weights
  size, estimated time, Download config.yaml, **Start training**. Foundation starts directly (CL) with "Learn from
  {n} examples" / "Train on {n} boxes".

### 4.2 Desktop: Runs and files tab (Train columns)

The frame's one `RunsTable` with Train columns (no second Runs tab): CL runs table (`run-list.js`) + AL stat tiles from 3 runs: Run, Family and size, Input (split v4 or "320
examples"), Measure (value, 95 % interval, n, or "Not enough data"), State, Version, Started, Origin
("Started by you", "Learn again on its own"), alerts badge. Selecting a row opens the run card on the right
(≥ 1440 px) or below: header with state, tiles (epoch, loss, best metric at epoch n, examples split), two
charts with table toggle, steps list, log ("Log of run #{n}", Download the whole log), quality alerts list
("These are warnings, not errors…"), warnings, folded "Parameters used", actions **Cancel** / **Stop and
keep the best epoch** / **Resume** ("Goes on after epoch {epoch}, with the same settings") / **Repeat**.

### 4.3 Desktop: Versions and model card

```
│ Version m7 is the current one: only it is used by "current version" links (Annotate, Predict).    │
│ Version  Type / family / size            Input  Created  mAP50 on measure set (95 %) Status         │
│ m8       Traditional · RT-DETR · R50     split v4 26 Dec  0.74 (0.71–0.77) on 118   Candidate       │
│ m7       Foundation · OWLv2 · B/16       420 ex 24 Dec   0.71 (0.68–0.74) on 118   ✓ Current       │
│ m3       Imported · street.onnx          —      10 Dec   Not measured              Imported        │
├───────────────────────────────────────────────────────────────────────────────────────────────────┤
│ m8 · Traditional · RT-DETR · R50                                [Make current] [Compare with…] ⋯ │
│ Measured on measure set v2   mAP50 0.74 (0.71–0.77) · mAP50-95 0.48 (…) on 118 images, 14 groups │
│   Confidence interval by bootstrap: the 118 measure images drawn again 200 times…                  │
│ What it learned from   split v4 train 826 / val 236 · seed 42 · run #12 · 41 min · cuda:0        │
│ Lineage   parent m7 (foundation → traditional) · split v4 (base split v3, test = measure set) · fingerprints │
│ License   Apache-2.0 (code and weights)       Quality alerts: none                                │
│ Note      [Add a note]                         ▸ Parameters  ▸ Training charts                     │
```

- Statuses (pipeline §2.1): Candidate (every new version), Current, Archived (hidden from pickers, kept),
  Imported; Q1 settles it: no Rejected.
- Card actions: **Make current**, **Compare with…** (disabled "Compare needs two versions."), **Export
  model** (an action that writes an action row; one export code path, S4), ⋯ Archive, **Delete output files**
  (decision 12: refused for the current version until another is promoted; dependents listed).
- **Compare** section (CL): Base (A) / Version to judge (B), swap (X), verdict strip with icon + word,
  difference with interval, "Images compared", per-class table, "What this does not say".

### 4.4 Tablet and phone

- Tablet: "This run" column moves under the steps with a sticky footer for the primary; run card below the
  runs table; charts full width.
- Phone (pipeline §7): Runs and files and Versions read-only cards with state, metric and interval; Cancel a running
  run allowed; Make current allowed with its dialog; no new runs ("Start training on a larger screen.").

## 5. States

| State | What shows |
|---|---|
| No input | "Connect this block to a Split (traditional) or to annotated items (foundation) on the canvas." |
| Not enough examples | Footer note once (CL): "Needs at least 2 classes with {per_class} examples each (so far {ready})."; still startable where the family allows |
| Licence needed | Family row disabled + "{family}: read and accept the {name} license"; run refused `licence_required` |
| Weights needed | Consent dialog on start (size, licence, source); refused before queueing `weights_consent_required` |
| Queued | "Waiting for its turn…" + Remove from queue |
| Running | Status line with epoch and ETA, Cancel, Stop and keep the best epoch; frame chip "running n %" |
| Failed / interrupted | "Failed: {reason}" + Retry; "Interrupted when the app closed." + Resume when a checkpoint exists |
| Done | Toast "Version m{n} was made." (the first version is current; a later one: "It is a candidate: make it current in Versions.") + Open version |
| Stale input | Soft line: "{n} images changed after split v{version}; training uses the split as it was." (AL) |
| No versions | "No versions yet" / "A version appears when a training finishes." + Go to Train |

## 6. Interactions

1. **Brief start** (first run in the project): one sentence and the primary; "Choose another network" opens
   the steps (remembered per block).
2. **Change family**: the "Switching to {model}:" line lists what changed (≤ 4, then "+N"); Reset to defaults.
3. **Accept a licence**: dialog; checkbox gates the button; toast "The AGPL-3.0 license was accepted: the
   Ultralytics models can be chosen now."
4. **Start**: traditional → Review step → Start run; foundation → consent if needed → start. Two runs of one
   block never overlap (`block_run_active`).
5. **Stop and keep the best epoch** writes the stop file and makes a version from the best epoch; **Cancel**
   asks ("The run stops. If an epoch has finished, its checkpoint is kept and the run can be resumed.").
6. **Make current**: dialog "Make m{n} current?" with bullets: "From now on blocks linked to the current
   version use m{n}.", the verdict against the current version when computable (icon + word + interval), "Your
   labels are never changed."; consumers show **Needs a run** (pipeline §5.2).
7. **Auto-learn** (off): switch + "After this many new examples" [20]; state line per CL (Off, counting,
   due, paused…); it never promotes.

## 7. Keyboard and screen reader

- Tabs: arrows wrap, Home / End. Radio groups (type, family, size, kind): roving tabindex, arrows; an sr-only
  live summary "Traditional, RetinaNet, ResNet-50, fine-tuning".
- Disabled families stay focusable with the reason as their description.
- Charts: `role=group`, focusable, arrows read each epoch through an sr-only live region (AL); "View as a
  table" toggle (CL).
- Runs and Versions tables: captions, Arrow Up / Down / Home / End move the selected row; the card heading
  receives focus on selection.
- Progress: `role=status`, announce start, each 25 %, stop, finish, failure (#166), ETA not announced.
- Dialogs: licence focuses the checkbox; Make current focuses Cancel; Esc closes.

## 8. Copy (en / pt)

Keys in `frontend/src/blocks/train/i18n/{en,pt}.json` under `train.*`, from CL `ui.models.*` and AL `tr.*`,
`md.*` where they fit (UTF-8 from the source JSON). pt keeps epoch, batch, fine-tuning, LoRA, head, seed,
mAP, macro-F1, ONNX, AMP, EMA; "versão m7" is feminine ("a m7").

| Key | en | pt |
|---|---|---|
| `tabs.train` / `versions` / `parameters` / `files` | Train / Versions / Parameters / Runs and files | Treinar / Versões / Parâmetros / Execuções e arquivos |
| `type.traditional` | Traditional — trains a network on a split | Tradicional — treina uma rede sobre um split |
| `type.foundation` | Foundation — learns from examples, no split | Foundation — aprende com exemplos, sem split |
| `type.needSplit` | Connect this block to a Split on the canvas. | Conecte este bloco a um Split no canvas. |
| `type.noSplit` | Foundation training does not use a split; connect the items directly. | O treino foundation não usa split; conecte os itens diretamente. |
| `way.examples` | Learns from examples | Aprende com exemplos |
| `way.finetune` | Fine-tuning | Fine-tuning |
| `start.transfer` / `finetune` / `scratch` | Transfer learning / Fine-tuning / From scratch | Transfer learning / Fine-tuning / Do zero |
| `badge.recommended` | Recommended | Recomendada |
| `badge.gpu` | Requires a GPU | Requer GPU |
| `licence.permissive` | Permissive {code} | Permissiva {code} |
| `licence.research` | Research only | Só para pesquisa |
| `reset` | Reset to defaults | Restaurar padrões |
| `brief` | Learns from {examples} with {network}, the recommended choice. | Aprende com {examples} usando {network}, a escolha recomendada. |
| `brief.other` | Choose another network | Escolher outra rede |
| `review` | Review and start | Revisar e iniciar |
| `startRun` | Start training | Iniciar treino |
| `learnFrom` | Learn from {count, plural, one {# example} other {# examples}} | Aprender com {count, plural, one {# exemplo} other {# exemplos}} |
| `consent.title` | Download the model weights? | Baixar os pesos do modelo? |
| `consent.size` | Size: {size}. License: {licence}. | Tamanho: {size}. Licença: {licence}. |
| `consent.private` | Your images are never uploaded anywhere. | Suas imagens nunca são enviadas a lugar nenhum. |
| `agpl.title` | The AGPL-3.0 license of ultralytics | A licença AGPL-3.0 do ultralytics |
| `agpl.check` | I have read the AGPL-3.0 license and accept it for this workspace | Li a licença AGPL-3.0 e a aceito para este workspace |
| `agpl.accept` | Accept the license | Aceitar a licença |
| `progress.epoch` | Training: epoch {done} of {total} at most. | Treinando: época {done} de no máximo {total}. |
| `progress.preparing` | Preparing: reading the images and the weights | Preparando: lendo as imagens e os pesos |
| `stopBest` | Stop and keep the best epoch | Parar e manter a melhor época |
| `resume` | Goes on after epoch {epoch}, with the same settings | Continua depois da época {epoch}, com as mesmas configurações |
| `alerts.intro` | These are warnings, not errors: you can still use this version, but check them first. | São avisos, não erros: você ainda pode usar esta versão, mas confira antes. |
| `ci.note` | Confidence interval by bootstrap: the {total} measure images drawn again {resamples} times with replacement. It shows how much the value depends on which images are in the measure set, not how much it varies between trainings. | Intervalo de confiança por bootstrap: as {total} imagens do measure set sorteadas de novo {resamples} vezes com reposição. Mostra quanto o valor depende de quais imagens estão no measure set, não quanto varia entre treinos. |
| `status.candidate` / `current` / `archived` / `imported` | Candidate / Current / Archived / Imported | Candidata / Atual / Arquivada / Importada |
| `makeCurrent` | Make current | Tornar atual |
| `makeCurrent.title` | Make m{n} current? | Tornar a m{n} atual? |
| `makeCurrent.labels` | Your labels are never changed. | Seus rótulos nunca são alterados. |
| `verdict.better` | {b} is better than {a} | {b} é melhor que {a} |
| `verdict.same` | No clear difference between {a} and {b} | Sem diferença clara entre {a} e {b} |
| `verdict.worse` | {b} is worse than {a} | {b} é pior que {a} |
| `verdict.nodata` | Not enough data | Dados insuficientes |
| `verdict.never` | The verdict never makes a version current: only you do that. | O veredito nunca torna uma versão atual: só você faz isso. |
| `advice.ready` | Every class has about 50 examples and the last two memory versions showed no clear difference: try fine-tuning or a traditional model. | Cada classe tem cerca de 50 exemplos e as duas últimas versões com memória não mostraram diferença clara: experimente fine-tuning ou um modelo tradicional. |
| `autoLearn.title` | Learn again on its own | Aprender de novo sozinho |
| `autoLearn.off` | Off. You start each training. | Desligado. Você inicia cada treino. |
| `done` | Version m{n} was made and is now current. | A versão m{n} foi criada e agora é a atual. |
| `done.candidate` | Version m{n} was made. It is a candidate: make it current in Versions. | A versão m{n} foi criada. Ela é candidata: torne-a atual em Versões. |
| `phone` | Start training on a larger screen. | Inicie treinos em uma tela maior. |

## 9. Tokens

Steps and radio cards `--bg-surface`, selected `--accent` outline + check (C3); badges `--accent-soft`
(Recommended), neutral `--bg-surface-2`; licence chips `--warning-soft` (research, gated) with icons;
verdict icons `--success` / `--text-2` / `--danger` with words; charts: loss and metric series from the
dataviz palette, best-epoch dot `--accent`; sticky footer `--z-sticky`; numbers `--font-mono`. No new token.

## 10. Delivery

Foundation Train (memory, matching, weights consent, training snapshots, model versions, first version
current, Make current with the paired verdict) ships in slice **S2**; traditional Train (vendored
activelabel workers, licence gate, ONNX export action) in slice **S4** ([11-delivery-plan.md](../11-delivery-plan.md)
§2 and §4). Finetune and LoRA with resume, K-fold, grid/random/replicas beyond Single and auto-learn are
deferred (11 §5). Each slice is planned in PR-sized steps from this spec when it starts. The API contract is
written per slice, like [13-slice1-contracts.md](../13-slice1-contracts.md); endpoints (catalogues, licence
accept, model versions, promote) are in [10-project-pipeline.md](../10-project-pipeline.md) §3.13 and §6.

## 11. Review checklist

- [ ] Common checks of [12-ui-conventions.md](../12-ui-conventions.md) (words, states, verbs, tokens).
- [ ] Traditional with no Split linked: the fix sentence shows; with one, the latest split is the input.
- [ ] Ultralytics: disabled until the licence is accepted; acceptance kept with its date.
- [ ] Foundation first run: brief start, consent shows size, the first version, m1, is current.
- [ ] Cancel and Resume a traditional run; Stop and keep the best epoch on a finetune run.
- [ ] Make current shows the verdict and turns Predict downstream to **Needs a run**; the current version cannot be removed.
- [ ] Charts readable by keyboard and as tables; every metric reads "0.71 (0.68–0.74) on 118 images, 14 groups".

## 12. Open questions

**Answers (2026-12-26).** Working proposals, open to review, unless a decision is named.

- **Q1** Statuses **Candidate, Current, Archived, Imported**; no Rejected. The first version is current.
- **Q2** The verdict **never gates** Make current; it is shown in the dialog.
- **Q3** The type is **fixed per block** (two block types behind one tile); switching type means adding a second
  Train block, and lineage links the versions.
- **Q4** **Single and Replicas first**; Grid and Random later.
- **Q5** **Show size and licence** before a weights download.

No question specific to this screen stays open.
