"""Tasks and kinds of output head a model can have, shared by import, registry and workers.

Tasks: ``detection`` (run by the Detect block), ``classification`` (run by the Classify block) and
``semantic_segmentation`` (run by the Semantic segmentation block).

Heads:

* ``raw``: ``[1, 4 + classes, anchors]`` (or its transpose), boxes as centre, width and height and one
  score per class; the Detect block applies the score threshold and NMS.
* ``end_to_end``: ``[1, N, 6]`` rows ``x1, y1, x2, y2, score, class`` with NMS already applied inside the
  graph (YOLOv10-style, or ``nms=True`` exports); the Detect block skips NMS.
* ``class_scores``: ``[1, classes]``, one score per class for the whole input (a classifier); logits or
  probabilities, the Classify block applies a softmax unless the row already sums to 1.
* ``class_map``: ``[1, classes, height, width]``, one score per class for every pixel of an output grid
  that covers the whole input (a semantic segmenter, at the input size or smaller); logits or
  probabilities, the Semantic segmentation block applies a softmax over the classes unless every pixel
  already sums to 1.
"""

TASK_DETECTION = "detection"
TASK_CLASSIFICATION = "classification"
TASK_SEMANTIC_SEGMENTATION = "semantic_segmentation"
MODEL_TASKS = (TASK_DETECTION, TASK_CLASSIFICATION, TASK_SEMANTIC_SEGMENTATION)

HEAD_RAW = "raw"
HEAD_END_TO_END = "end_to_end"
HEAD_CLASS_SCORES = "class_scores"
HEAD_CLASS_MAP = "class_map"
MODEL_HEADS = (HEAD_RAW, HEAD_END_TO_END, HEAD_CLASS_SCORES, HEAD_CLASS_MAP)
DETECTION_HEADS = (HEAD_RAW, HEAD_END_TO_END)
