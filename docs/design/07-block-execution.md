# 07 — Decision: where block execution lives

Status: accepted (issue #49, answers question 5 of #25). Prepared with AI assistance; needs human review.

## Problem

The server never runs blocks (02-workflow-engine.md §5): a worker process runs the workflow item by
item. But the layer rules allowed workers to import only `workers/` and the pure `media/` library, so
a worker could not import `workflow/` to plan and run a graph.

Options considered:

1. **Pass a compiled plan to the worker** (a serialized execution order and parameters). The worker
   would need its own copy of the plan format, the port values and the cache keys: a second
   implementation of the engine that can drift from the first.
2. **Let workers import `workflow/` as a pure shared library**, like `media/`.

## Decision

Option 2.

- `workflow/` joins `media/` as a **worker-shared library**. It must stay pure: it imports only the
  standard library, pydantic and itself. It never imports the database, the server or heavy ML
  libraries (torch, onnxruntime, cv2 and the rest of the list in `tests/rules/test_layers.py`).
- The server **validates** a workflow (save, the validate endpoint) and sends the worker the
  **canonical workflow document and its hash**, never a pickled object. The worker loads the
  document with the same `load_workflow`, plans it with the same code, and refuses to run if the
  hash differs.
- **Block types** (manifest, parameters, ports, planning) live in `workflow/`. Pure CPU blocks
  (filters, NMS, Slice, Stitch, Crop, Attach labels, Condition, Output) also execute there.
- **Model blocks** keep their type in `workflow/` but their **executor** lives in `workers/`
  (for example `workers/blocks/`), because only workers may import ML libraries. The worker
  registers those executors at start-up.
- Results leave the worker as JSON lines and files, as today; only the server writes the database.

## Consequences

- One engine: the editor, the validate endpoint and the runner share the same code and hashes.
- `tests/rules/test_layers.py` lists `workflow` in `WORKER_SHARED_LIBRARIES`; the purity test
  keeps it free of project code outside itself.
- Adding a model block means two pieces: the type in `workflow/`, the executor in `workers/`.
