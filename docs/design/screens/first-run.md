# Screen spec — First-run cards and the empty canvas

Status: **draft for review** (2026-12-26, consolidation after the panel review). Prepared with AI assistance;
every decision here needs review before it becomes binding. Decision 24 of
[10-project-pipeline.md](../10-project-pipeline.md) §0 is binding: a new project's canvas opens empty,
with guidance, never a template. Words follow [12-ui-conventions.md](../12-ui-conventions.md).

Route: `/p/:pid/canvas` when the canvas has no blocks. Slice: S1 (cards 1 and 3), S2 (card 2 once the
example dataset is chosen).

## 1. Layout

```text
┌ Canvas · empty ───────────────────────────────────────────────────────────────┐
│                    How do you want to start?                                   │
│  ┌ Import images ──────┐ ┌ Try example data ───┐ ┌ Import a model to predict ┐ │
│  │ From a folder or    │ │ 200 small images    │ │ Run a model you already    │ │
│  │ files; video frames │ │ with labels, to see │ │ have on your images        │ │
│  │ too.                │ │ the whole loop.     │ │ (ONNX).                    │ │
│  │ [Import images]     │ │ [Use example data]  │ │ [Import a model]           │ │
│  └─────────────────────┘ └─────────────────────┘ └────────────────────────────┘ │
│          Or drag a block from the palette. Start with Import.                  │
└────────────────────────────────────────────────────────────────────────────────┘
```

- The palette stays open; the cards sit in the middle of the empty canvas and disappear when the first block
  is added. They come back if every block is deleted.
- Under the hint, **Browse all blocks** (secondary, `canvas.empty.browse`) opens the palette and moves the focus
  to its search (on a tablet it opens the palette drawer). It is the keyboard path to "drag a block".
- The title is the region's heading and reads as the main line of the empty canvas (`--text-lg`, above the card
  titles); a single card keeps its natural width (at most 3 × 280 px for the row), it is not stretched across the
  canvas.
- Tablet: cards in a column. Phone: the canvas is read-only, so the cards link to the same actions as plain
  buttons (each card only adds blocks and opens a block screen, which works on a phone); see Open question 2.
- A read-only empty canvas (archived project, older canvas version) shows `canvas.empty.title` and
  `canvas.empty.body` instead of the cards, because nothing can be added.

## 2. What each card does

| Card | Result |
|---|---|
| Import images | Adds an Import block, saves canvas v1 silently, selects the block and opens its block screen on the `import` tab (`/p/:pid/blocks/:bid/import`) |
| Try example data | Adds an Import block whose source is the bundled or downloaded example set (asks before downloading, with size and licence) |
| Import a model to predict | **S1: shown only when at least one model is linked to the project** (Project settings > Models; [11-delivery-plan.md](../11-delivery-plan.md) F9 "card 3 hidden without a model"). Opens a picker of the project's models ("Choose a model"); on a choice adds Import and Predict linked, with the model in Predict's `model_id`, saves canvas v1 silently and opens Predict's `parameters` tab (`/p/:pid/blocks/:bid/parameters`). See Open question 3 |

After the first block, a free output port shows **one** suggested next block plus **More…** with the valid
ones (10 §3.18). The suggestion is the next *registered* block: in S1, after Import it is Predict (Annotate
is suggested from S2, when it is registered).

## 3. Copy (en / pt)

| Key | en | pt |
|---|---|---|
| `firstRun.title` | How do you want to start? | Como você quer começar? |
| `firstRun.import` | Import images | Importar imagens |
| `firstRun.importBody` | From a folder or files; video frames too. | De uma pasta ou de arquivos; frames de vídeo também. |
| `firstRun.importAction` | Import images | Importar imagens |
| `firstRun.example` | Try example data | Experimentar dados de exemplo |
| `firstRun.model` | Import a model to predict | Importar um modelo para predizer |
| `firstRun.modelBody` | Run a model you already have on your images (ONNX). | Rode um modelo que você já tem nas suas imagens (ONNX). |
| `firstRun.modelAction` | Import a model | Importar um modelo |
| `firstRun.picker.title` | Choose a model | Escolha um modelo |
| `firstRun.picker.body` | The models of this project. The Predict block uses the one you choose; you can change it in its Parameters. | Os modelos deste projeto. O bloco Predizer usa o que você escolher; dá para trocar nos Parâmetros dele. |
| `firstRun.picker.use` | Use this model | Usar este modelo |
| `firstRun.hint` | Or drag a block from the palette. Start with Import. | Ou arraste um bloco da paleta. Comece por Importar. |
| `canvas.empty.browse` | Browse all blocks | Ver todos os blocos |

## 4. Delivery

Slice S1 builds cards 1 and 3 (F9, after the canvas F8a–F8c and the block frame F12; card 3 also needs B13; the new-project page that opens this canvas is F16).
Card 2 waits for S2 and for the example dataset. See [11-delivery-plan.md](../11-delivery-plan.md) §3.

## 5. Open questions

1. **Open question: which public example dataset** backs "Try example data" (licence, size, task coverage);
   see 10 §12.2. Until it is chosen, the card is hidden.
2. **Open question: what does a phone show on a new project's empty canvas?** Today it shows "This canvas is
   empty." and Browse all blocks, which opens a palette that cannot add: a dead end for a newcomer on a phone.
   Recommended: show the Import images card as a plain button (it adds one block and opens the Import screen,
   which works on a phone), and replace Browse all blocks with the note "Open on a larger screen to link more
   blocks."
3. **Open question: card 3 says "Import a model" but, in S1, only picks a model already linked.** A newcomer
   with no model never sees the card and has to find Project settings > Models first. Recommended: always show
   the card when Predict is registered; its picker lists the project's models and offers **Import a model**
   (the `.onnx` path form of Project settings, [model-picker.md](model-picker.md)), so the card does what it
   says. Until then, the action reads **Choose a model** / **Escolher um modelo**.

## 6. Reviewer checklist (designer + UX/UI)

Walked on 2026-12-28 against [12](../12-ui-conventions.md), [13](../13-slice1-contracts.md) and the built
screen (`frontend/src/canvas/firstRun/`, `canvas/CanvasEmpty.tsx`) at 1440, 1024 and 375 px, light and dark,
en and pt.

- [x] Decision 24: the canvas opens empty, never a template; the cards add one block (or Import + Predict) only.
- [x] Card 1 adds Import, saves canvas v1 silently and opens `/p/:pid/blocks/:bid/import` (Import's default tab).
- [x] Card 3 adds Import and Predict linked with `model_id` set and opens Predict's Parameters (13 §5.2).
- [x] Card 2 hidden until the example dataset is chosen (decision 33); no "coming soon".
- [x] Words: "bloco", Importar, Predizer (12 §1.2); banned words of 12 §1.4 and decision 28 absent; pt keeps ONNX.
- [x] Light and dark: text and buttons readable; the primary is the Import card only.
- [ ] Phone: cards as plain buttons (Open question 2).
- [ ] Card 3 reachable by a newcomer with no model (Open question 3).
- [ ] Visual weight: the title reads above the card titles and a single card is not stretched (§1).
