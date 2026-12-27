"""Tasks and kinds of output head a model can have, shared by import, registry and workers.

Tasks: ``detection`` (run by the Detect block), ``classification`` (run by the Classify block),
``semantic_segmentation`` (run by the Semantic segmentation block) and ``zero_shot_detection`` (run by
the Zero-shot detect block).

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
* ``text_queries``: an open-vocabulary detector (OWL-ViT / OWLv2 style) with two outputs, ``logits``
  ``[1, boxes, prompts]`` (one logit per box and vocabulary prompt) and ``pred_boxes`` ``[1, boxes, 4]``
  (centre, width and height relative to the padded square input); the class names are its prompts.
"""

TASK_DETECTION = "detection"
TASK_CLASSIFICATION = "classification"
TASK_SEMANTIC_SEGMENTATION = "semantic_segmentation"
TASK_ZERO_SHOT_DETECTION = "zero_shot_detection"
MODEL_TASKS = (TASK_DETECTION, TASK_CLASSIFICATION, TASK_SEMANTIC_SEGMENTATION, TASK_ZERO_SHOT_DETECTION)

HEAD_RAW = "raw"
HEAD_END_TO_END = "end_to_end"
HEAD_CLASS_SCORES = "class_scores"
HEAD_CLASS_MAP = "class_map"
HEAD_TEXT_QUERIES = "text_queries"
MODEL_HEADS = (HEAD_RAW, HEAD_END_TO_END, HEAD_CLASS_SCORES, HEAD_CLASS_MAP, HEAD_TEXT_QUERIES)
DETECTION_HEADS = (HEAD_RAW, HEAD_END_TO_END)
