"""Kinds of detection output head a model can have, shared by import, registry and worker.

* ``raw``: ``[1, 4 + classes, anchors]`` (or its transpose), boxes as centre, width and height and one
  score per class; the Detect block applies the score threshold and NMS.
* ``end_to_end``: ``[1, N, 6]`` rows ``x1, y1, x2, y2, score, class`` with NMS already applied inside the
  graph (YOLOv10-style, or ``nms=True`` exports); the Detect block skips NMS.
"""

HEAD_RAW = "raw"
HEAD_END_TO_END = "end_to_end"
MODEL_HEADS = (HEAD_RAW, HEAD_END_TO_END)
