# 02 — Workflow engine and block catalog

## 1. Concepts

- **Workflow**: a directed acyclic graph of **blocks** connected through **typed ports**. Stored as
  JSON (`workflow.json`, schema-versioned). Saved edits create an immutable **workflow version**.
- **Block type**: a Python class plus a manifest (id, version, category, ports, parameter JSON Schema,
  device needs, i18n keys, icon). The inspector form is generated from the JSON Schema — a new block
  needs no frontend code unless it wants a custom widget.
- **Model slot**: a block that runs a model (detect, classify, segment…). Each slot points to a
  *model source*: a foundation model (zero-shot), a model trained in this project, or imported
  weights. Every model slot is also an **annotation target**: its labels, datasets and trained
  versions live under that slot.

## 2. Port kinds

| Kind | Payload | Produced by | Consumed by |
|---|---|---|---|
| `image` | Image reference + size | Input | Everything |
| `tiles` | List of sub-images + transform to parent | Slice | Model blocks, Stitch |
| `crops` | Sub-images from regions + transform to parent + source region id | Crop | Model blocks, Re-project |
| `detections` | Boxes, class, score, optional track id | Detect, Zero-shot detect, Filter, Stitch | Filter, Crop, SAM refine, Visualize, Output |
| `instances` | Detections + masks (RLE) | Instance seg, SAM refine | Filter, Crop, Output |
| `semantic_mask` | Class map: one RLE mask per class present (no overlap), with the class's mean probability | Semantic seg | Output, Region stats |
| `classifications` | Top-k classes + scores, per image or per region id | Classify | Attach labels, Filter, Output |
| `scalars` | Named numbers (counts, areas) | Count, Region stats | Condition, Output |
| `boolean` | Gate signal | Condition | Any block's optional `when` port |
| `report` | Rows for the final report | Output | — |

A connection is valid when kinds match, or when an adapter exists (e.g. `instances → detections`
drops masks). Invalid drags are refused visually while dragging, with the reason in a tooltip.

**Every geometric payload carries a `transform` chain to the original image.** This is what makes
crop → classify → show on the full image (requirement 2e) exact, and what lets tiles be stitched.

## 3. Block catalog (v1)

| Category | Block | Purpose | Requirement |
|---|---|---|---|
| Input | Image / Video frames | Entry point; video expands to frames | 2, video |
| Pre-process | **Slice (SAHI)** | Tile size, overlap, include full image option | 2a |
| | Resize / Pad / Normalize, ROI crop (fixed region) | Geometry and fixed regions of interest | 2f |
| Models | **Detect** | Object detection (trained or imported) | 2b |
| | **Zero-shot detect** | Text-prompted detection (OWLv2 / Grounding DINO) | 20 |
| | **Classify** | Image or per-region classification | 2b, 2e |
| | **Semantic segmentation** | Pixel classes | 2b |
| | **Instance segmentation** | Masks per object | 2b |
| | **SAM refine** | Boxes/points → masks (SAM 2.1 / SAM-HQ / MobileSAM) | 21 |
| | Embed *(catalog phase 2)* | Embeddings for similarity / few-shot heads | 20 |
| | Anomaly *(catalog phase 2)* | Patch-level anomaly score | 2f |
| Logic | **Class filter** | Keep/drop classes chosen by the user | 2d |
| | Score / size / area filter, NMS / WBF | Clean detections | 2f |
| | **Condition (gate)** | "Run next block only if class X (or any of X, Y) is present / count ≥ k" | 2d |
| Regions | **Crop** | Regions → crops with padding/square options → next stage | 2c, 2e |
| | **Stitch** | Merge tile results to full image (NMS/WBF across tiles) | 2a |
| | **Attach labels** | Write second-stage classifications onto the first-stage regions | 2e |
| | Count / Region stats, Line-zone count *(video)* | Measurements | 2f |
| Video *(catalog phase 2)* | Track (ByteTrack/BoT-SORT), SAM 2 propagate | Temporal identity | video |
| Output | **Output / Report** | Final overlay on the full image, table per region, JSON/CSV | 2e |
| | Visualize | Overlay preview (boxes, masks, labels) | — |

Bold = in the first release of the engine. Others are added later by dropping a module + manifest.

### 3.1 Templates offered in the wizard

1. Classify whole images.
2. Detect objects.
3. Small objects: Slice → Detect → Stitch.
4. **Detect → Crop → Classify → Attach labels** (cascade, result on full image).
5. Detect → Condition("class X present") → Instance segmentation.
6. Zero-shot detect → SAM refine (pre-annotation with foundation models).
7. Semantic segmentation.
8. Blank canvas.

## 4. Example: requirement 2e

```mermaid
flowchart LR
  IN[Image] --> SL[Slice 640px, 20%]
  SL --> DET[Detect: vehicle, person]
  DET --> ST[Stitch NMS]
  ST --> F[Class filter: vehicle]
  F --> C[Crop pad 10%]
  C --> CL[Classify: car, truck, bus]
  CL --> AT[Attach labels]
  ST --> AT
  AT --> OUT[Output: full image + report per region]
```

## 5. Execution

- **Validation** (on every edit, server-side authoritative): DAG, kinds, required inputs, model slot
  task vs block task, classes referenced exist, device availability, block versions known.
- **Runner process**: one long-lived **worker session per activity** loads the models the activity needs once
  and keeps them resident; the DAG is orchestrated **inside that runner**, item by item (CPU logic
  between GPU models is cheap there). The server never runs blocks.
- **Batching**: tiles/crops of one item (and of several items for the same model block) are batched
  up to a dynamic batch size; on out-of-memory the runner halves the batch and retries.
- **Cache key (Merkle)**: `hash(block type@version, params, hashes of all inputs, model version)`,
  where the input hash of the *Input* block is the item content hash. An upstream change (e.g. Crop
  padding) therefore invalidates everything downstream, and only that.
- **Gates and skips**: a false gate produces a typed **empty value** of the output kind (marked
  `skipped`). Blocks receiving empty inputs run their documented merge rule: Stitch/Attach labels
  pass the other inputs through; model blocks output empty; Output records "skipped by <gate>" in
  the report. Never an error.
- **Test on a sample** (editor): interactive-priority activity on one item; each block shows a thumbnail
  of its output and its timing.
- **Predict** (batch): queued activity over a selection, a dataset version or a folder; partial results
  visible; cancellable; resumable because results are written idempotently per `(run id, item)`.
- **Pre-annotation** uses the same engine and writes *suggestions* (never labels) per model slot.
- Every run stores a **trace** per item (block timings, counts, skips) for debugging and the report.

## 6. Geometry and transforms (normative)

- Coordinates are pixels of the **original image**, float64, origin top-left, `x` right, `y` down;
  boxes are `[x0, y0, x1, y1)` half-open.
- A transform chain is a list of affine 2×3 matrices (crop offset, pad, resize, flip); re-projection
  multiplies the inverse chain. Masks are re-projected by warping their RLE with nearest-neighbour
  and rounding by "pixel centre inside the polygon".
- Stitch: per-class NMS (IoU threshold param) across tiles, with optional "drop boxes cut by a tile
  border when a fuller one exists"; with *include full image* both sources join the same NMS. A box
  touching an inner side of its tile is replaced only by a larger box of its class that covers it
  (`cut_overlap`), scores at least `cut_score_ratio` times its score and reaches past that side; a
  box that merely contains it never replaces it. Equal-score ties (here and in NMS) are broken by
  box coordinates, then class, so results do not depend on upstream hashes.
- **Detector contract for tiles:** a detection made in a tile carries a `transform` that *starts
  with* the tile's chain (`tile.transform`); a detector may append its own steps (resize, letterbox)
  after it. Stitch finds the tile as the longest tile chain that is a prefix of the detection's
  chain; a detection that matches no tile is never treated as cut.
- **Region ids** link a detection to its crop and to the classification Attach labels writes back,
  so they must be unique among the regions of one item's run. Scheme (`assign_region_ids`,
  `workflow/blocks/region_ids.py`): `r-` + the first 12 hex digits of SHA-256 of
  `namespace|class|box`, the box in the original image rounded to 0.01 px. Same input, same ids, in
  any edge order (cache keys stay stable); regions sharing the whole key get `-1`, `-2`... by
  descending score. **Stitch** renumbers every output region (namespace = node id), because ids a
  detector gave per tile (`det-0` in each tile) collide once tiles merge. **Crop** and **Attach
  labels** keep an id that is unique in their input and derive one (namespace `auto`, identically in
  both) for detections without an id or sharing one, so no region is dropped. **Contract for
  detector blocks:** set `region_id` on every detection, unique within the block's output (a
  per-tile counter is not enough; prefix it with the tile); duplicates and missing ids are resolved
  downstream as above, but a detector's own ids are only kept when they are unique.
- A multi-edge input takes several edges but never the same (source node.port, target node.port)
  pair twice (`workflow_duplicate_connection`).
- **Golden tests** (fixed images + expected JSON) cover slice→stitch, crop→classify→attach,
  pad/resize, masks through chains. Any change to geometry code must keep them green.

## 7. Classes

The project has one **class catalog**; each model slot selects or defines its own **class set**
(the detector's `vehicle` and the classifier's `car/truck/bus` are different sets). Renaming in the
catalog propagates; removing a class used by labels requires the explicit migrate/archive/discard
choice.

## 8. Versions of blocks and workflows

A workflow version pins each block's `type@version`. A new block version never changes old workflow
versions or their cached outputs; a **migrator registry** upgrades workflow JSON between schema and
block versions, tested from fixtures of every released version.

## 9. How a block is added (requirement 2g)

1. `src/vision_workflow_builder/workflow/blocks/<category>/<name>.py` — one class implementing
   `BlockType` (`validate`, `plan`, `run`), docstrings and types.
2. `.../<name>.json` — manifest: ports, JSON Schema of params, device, i18n keys, icon.
3. i18n strings in `locales/en.json` and `locales/pt.json`.
4. Mirror test `tests/vision_workflow_builder/workflow/blocks/<category>/test_<name>.py`.
5. Rule tests check the manifest schema, i18n parity and mirror test automatically.

Later (not v1): third-party blocks installed as Python packages exposing the entry point
`vision_workflow_builder.blocks`, with the same manifest contract.

Requirement numbers in this document refer to [06-requirements.md](06-requirements.md).
