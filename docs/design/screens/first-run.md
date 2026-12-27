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
- Tablet: cards in a column. Phone: the canvas is read-only, so the cards link to the same actions as plain
  buttons.

## 2. What each card does

| Card | Result |
|---|---|
| Import images | Adds an Import block, saves canvas v1 silently, selects the block and opens its block screen on the `import` tab (`/p/:pid/blocks/:bid/import`) |
| Try example data | Adds an Import block whose source is the bundled or downloaded example set (asks before downloading, with size and licence) |
| Import a model to predict | Opens the model picker; on success adds Import and Predict linked, with the model chosen in Predict's Parameters |

After the first block, a free output port shows **one** suggested next block plus **More…** with the valid
ones (10 §3.18). The suggestion is the next *registered* block: in S1, after Import it is Predict (Annotate
is suggested from S2, when it is registered).

## 3. Copy (en / pt)

| Key | en | pt |
|---|---|---|
| `firstRun.title` | How do you want to start? | Como você quer começar? |
| `firstRun.import` | Import images | Importar imagens |
| `firstRun.example` | Try example data | Experimentar dados de exemplo |
| `firstRun.model` | Import a model to predict | Importar um modelo para predizer |
| `firstRun.hint` | Or drag a block from the palette. Start with Import. | Ou arraste um bloco da paleta. Comece por Importar. |

## 4. Delivery

Slice S1 builds cards 1 and 3 (F9, after the canvas F8a–F8c and the block frame F12; card 3 also needs B13; the new-project page that opens this canvas is F16).
Card 2 waits for S2 and for the example dataset. See [11-delivery-plan.md](../11-delivery-plan.md) §3.

## 5. Open questions

- **Open question: which public example dataset** backs "Try example data" (licence, size, task coverage);
  see 10 §12.2. Until it is chosen, the card is hidden.
