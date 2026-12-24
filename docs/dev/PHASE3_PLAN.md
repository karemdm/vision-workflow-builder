# Phase 3 plan

Phase 3 delivers the workflow editor, the engine blocks, test on a sample and Predict (see
[05-engineering.md](../design/05-engineering.md#9-phases)). It is split into small issues: each one
is a short PR that is merged at once; fixes found later go in the next PR.

Issues are listed in merge order. Issues that do not depend on each other may run in parallel.

## Closing phase 2

| Issue | Content |
|---|---|
| #46 | Data screens review fixes (merged in #68) |
| #47 | Check the #22 fixes with tests and close #22 |
| #48 | Release v0.2.0 |

## Engine

| Issue | Content | Depends on |
|---|---|---|
| #49 | Decide where block execution lives (workers and the `workflow` layer, #25 question 5) | — |
| #50 | Workflow versions table and save/load API | — |
| #51 | Validation endpoint | #50 |
| #52 | Runner: compiled plan item by item, with a trace | #49 |
| #53 | Class filter, score/size filter, NMS | #52 |
| #54 | Slice (SAHI) and Stitch | #52 |
| #55 | Crop and Attach labels | #52 |
| #56 | Condition (gate) | #52 |
| #57 | Output/Report with mask re-projection | #52 |

## Models

| Issue | Content | Depends on |
|---|---|---|
| #58 | Import an ONNX model; Detect on CPU | #52 |
| #59 | Classify, semantic and instance segmentation | #58 |
| #60 | Zero-shot detect | #58 |
| #61 | SAM refine | #58 |

GPU steps stay in #18.

## Interface

| Issue | Content | Depends on |
|---|---|---|
| #62 | Workflow canvas and block palette | #50 |
| #63 | Edit a workflow and save a version | #51, #62 |
| #64 | Test on a sample | #52, #63 |
| #65 | Predict page | #57, #58 |
| #66 | Workflow templates in the New project wizard | #50 |

## Closing phase 3

| Issue | Content |
|---|---|
| #67 | Docs (en + pt) and release v0.3.0, then expert round 1 |
