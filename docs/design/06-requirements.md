# 06 — Requirements traceability

Summary (in English) of the owner's original requirements and where the design answers them.
"Adjusted" means the requirement was discussed and changed with the owner's agreement.

| # | Requirement (summary) | Answer | Status |
|---|---|---|---|
| 1 | Build on activelabel and continuous-learning, reuse their functions | README §1; 03; 04 | Planned |
| 2 | Block canvas at project creation | 01 §2.1, §3.1; 02 | Planned |
| 2a | Image slicing (SAHI-like) | 02 §3 Slice + Stitch | Planned |
| 2b | Detection, classification, semantic and instance segmentation | 02 §3 | Planned |
| 2c | Crop detected regions and send to the next stage | 02 §3 Crop | Planned |
| 2d | Run a block only if class X (or classes chosen) is present | 02 §3 Condition, Class filter; §5 skips | Planned |
| 2e | Detector → classifier on crops, result shown on the full image with a per-region report | 02 §4, §6; 03 §3.2 | Planned |
| 2f | Other expert-chosen operations | 02 §3 (NMS, filters, counts, SAM refine, zero-shot, tracking later) | Planned |
| 2g | Easy to extend | 02 §9 | Planned |
| 3 | Everything modular | 03 §2; 05 §1 | Planned |
| 4 | No nested def/class, no duplicated functions | 05 §2 rule tests | Planned |
| 5 | Typed, docstrings with Args/Returns | 05 §2 | Planned |
| 6 | English everywhere in code and docs | 05 §2 | Planned |
| 7 | Light/dark, Portuguese/English | 01 §6 | Planned |
| 8–10 | 2 parallel agents; small scopes; agent size by task complexity | 05 §8 | In use |
| 11 | Scalable, agile, intuitive, simple | 01; 03 §4 | Planned |
| 12 | Team of specialists, discussions when needed | 05 §8; README §5 | In use |
| 13 | Commercial-grade, clean design; research licences allowed | 01; 04 §7 licences | Planned |
| 14 | Any operating system | 03 §2 core, §3; 05 §4 CI matrix | Planned |
| 15 | Validation rounds by every specialist, newcomer and expert, abuse tests, routes/refresh | 05 §3, §9; 01 §3 | Planned (from end of phase 3) |
| 16 | Research commercial systems | 01 §7 and sources | Done (partial: some vendors had no usable public docs) |
| 17 | Issues for findings; new round after fixes | 05 §9 | Planned |
| 18 | No conflicting parallel work | 05 §8 (disjoint files, worktrees) | In use |
| 19 | CPU and/or GPU; GPU work recorded in an issue for another machine | 03 §7; 05 §9 | Planned |
| 20 | Pre-annotation from training or foundation models | 04 §4 | Planned |
| 21 | Annotation, review, validation with SAM | 04 §3, §4 | Planned |
| 22 | Final end-to-end documentation with diagrams | 05 §9 phase 8 | Planned |
| 23 | Release per expert round (minor for big, patch for small) | 05 §5 | Planned |
| 24 | Merge without waiting for all CI green | **Adjusted**: fast required CI + nightly non-blocking + auto-merge (D6) | Agreed |
| 25 | Import/export of weights, models, images; ONNX conversion; dataset/model versioning | 04 §2, §9; 03 §3.1 | Planned (formats phased) |
| 26 | Cancel operations; activity menu | 01 §4; 03 §5 | Planned |
| 27 | Pagination everywhere | 03 §4 | Planned |
| 28 | Public datasets on the Desktop for validation | 05 §7 | Planned |
| 29 | One shared venv | 05 §7 (dev venv; ML envs only when pins conflict) | Adjusted |
| 30 | Worktrees instead of re-cloning | 05 §7 | Planned |
| 31 | Merge by rebase | 05 §4 | Planned |
| 32 | Mirrored tests, ≥80 % coverage | 05 §2, §3 | Planned |
| 33 | Files ≤ ~1500 lines, functions ≤ ~150 lines | 05 §2 | Planned |
| 34 | Subpackages by concern | 05 §1 | Planned |
| 35 | Remove temp/cache files | 03 §3 cache; 05 §7 cleanup | Planned |
| 36 | Think and verify, don't just accept | README §4–5 decision log | In use |
| 37 | Many screen sizes | 01 §2, §6 | Planned |
| 38 | Resume interrupted training | 03 §5 resume levels; 01 §4 | Planned |
| 39 | Queue for CPU/GPU, cancellable; drag to reorder? | Yes, waiting activities within their queue, with keyboard alternative (01 §4; 03 §5) | Planned |
| 40 | Plan the interface well before building | This design; D7 vertical slices | In progress |
| 41 | Expert rounds when it pays off | D8 | Agreed |
| 42 | Careful dependency bounds | 05 §6 | Planned |
| 43 | Canvas at creation, then data/annotation/curation/training/evaluation/export | 01 §2.1 | Agreed with changes |
| 44 | Owner tests and suggests; suggestions are verified, not accepted blindly | Process | In use |
| + | Images and videos; frame extraction; similar frames kept in one split | 04 §2, §6 | Planned |
