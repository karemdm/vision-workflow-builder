# Zero-shot detection models

The **Zero-shot detect** block (`zero_shot_detect@1`) finds the objects that short text prompts
describe, with no training. It runs an OWL-ViT or OWLv2 model exported to one ONNX file, on the CPU
through ONNX Runtime like Detect and Classify (GPU: #18). The app never downloads weights and has no
`torch` or `transformers` dependency: you export the model once, on a machine that has them, and import
the `.onnx` file in **Models**.

## How prompts work

Turning text into embeddings needs the model's text encoder and tokenizer. To keep both out of the
app, the export computes the text embeddings of a **vocabulary** (the prompts you will want) and bakes
them into the graph. The block's `prompts` are then chosen from that vocabulary:

- matching ignores case and extra spaces (`"Red  Car"` finds `"red car"`);
- saving a workflow whose prompt is not in the vocabulary is refused (`workflow_prompt_not_in_model`);
- to look for something new, export again with a larger vocabulary and import the new file.

The block's class set maps the prompts to project classes by position: the first prompt becomes the
first class, and so on. A prompt marked "Not used" is not asked at all.

## What the app expects

| Item | Value |
|---|---|
| ONNX metadata `task` | `zero_shot_detect` |
| ONNX metadata `names` | the vocabulary, a Python list literal such as `['person', 'car']` (or give the names at import) |
| Input | one float image `[1, 3, S, S]`, square |
| Output `logits` | `[1, boxes, vocabulary]`, one logit per box and prompt (sigmoid applied by the block) |
| Output `pred_boxes` | `[1, boxes, 4]`, centre x, centre y, width, height relative to the padded square |
| Optional metadata `mean`, `std` | JSON lists of three numbers (pixels in 0..1); CLIP's values by default |
| Weights | inside the one file (no external data) |

The block pads each image (or tile, or crop) at the bottom and right to a square in grey, resizes it to
`S x S`, normalises it, keeps for every box its best prompt, drops boxes under `min_score`, merges
boxes of one prompt that overlap more than `iou_threshold` (NMS) and keeps at most `max_detections`.

## Export an OWLv2 or OWL-ViT model

Run this on any machine with `torch`, `transformers` and `onnx` installed (not in the app's
environment). It is a starting point: check it against the `transformers` version you use.

```python
import json

import onnx
import torch
from transformers import Owlv2ForObjectDetection, Owlv2Processor

CHECKPOINT = "google/owlv2-base-patch16-ensemble"  # Apache-2.0 weights
PROMPTS = ["person", "car", "red car", "dog"]  # the vocabulary the block can ask for
OUTPUT = "owlv2-vocabulary.onnx"

processor = Owlv2Processor.from_pretrained(CHECKPOINT)
model = Owlv2ForObjectDetection.from_pretrained(CHECKPOINT).eval()
side = processor.image_processor.size["height"]  # 960 for OWLv2

with torch.no_grad():
    tokens = processor(text=PROMPTS, return_tensors="pt")
    text_embeds = model.owlv2.get_text_features(**tokens)  # [vocabulary, dim]


class WithVocabulary(torch.nn.Module):
    """The image side of OWLv2 with the vocabulary's text embeddings baked in."""

    def __init__(self, detector: torch.nn.Module, queries: torch.Tensor) -> None:
        super().__init__()
        self.detector = detector
        self.register_buffer("queries", queries[None])  # [1, vocabulary, dim]

    def forward(self, pixel_values: torch.Tensor) -> tuple[torch.Tensor, torch.Tensor]:
        feature_map = self.detector.image_embedder(pixel_values=pixel_values)[0]
        batch, rows, cols, hidden = feature_map.shape
        feats = feature_map.reshape(batch, rows * cols, hidden)
        logits = self.detector.class_predictor(feats, self.queries)[0]
        boxes = self.detector.box_predictor(feats, feature_map)
        return logits, boxes


torch.onnx.export(
    WithVocabulary(model, text_embeds),
    torch.zeros(1, 3, side, side),
    OUTPUT,
    input_names=["pixel_values"],
    output_names=["logits", "pred_boxes"],
    opset_version=17,
)
exported = onnx.load(OUTPUT)
metadata = {
    "task": "zero_shot_detect",
    "names": repr(PROMPTS),
    "mean": json.dumps(processor.image_processor.image_mean),
    "std": json.dumps(processor.image_processor.image_std),
}
for key, value in metadata.items():
    entry = exported.metadata_props.add()
    entry.key, entry.value = key, value
onnx.save(exported, OUTPUT)
```

For OWL-ViT use `OwlViTForObjectDetection`, `OwlViTProcessor` and `model.owlvit.get_text_features`
(for example `google/owlvit-base-patch32`, input 768). OWL-ViT is much lighter on the CPU (576 boxes
per image against 3,600 for OWLv2 base at 960) but less accurate; the block pads to a square for both,
which OWL-ViT's own processor does not, so its scores can differ a little from the `transformers`
pipeline.

## Notes and limits

- OWLv2 base at 960 takes seconds per image on a CPU; prefer OWL-ViT or Slice to tiles of moderate size
  while the GPU path (#18) is not there.
- Scores of open-vocabulary detectors are low and not calibrated: start `min_score` near 0.1 and
  test the workflow on a sample image before a full Predict run.
- Free text prompts typed in the editor (a text encoder and tokenizer at run time), Grounding DINO and
  YOLO-World are not supported yet.
- The pre- and post-processing follows the OWLv2 code of karemdm/continuous-learning (Apache-2.0).
