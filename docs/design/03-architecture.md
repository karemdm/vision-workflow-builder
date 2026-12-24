# 03 — Architecture

## 1. Overview

```mermaid
flowchart TB
  subgraph Browser
    UI[React app: routes, TanStack Query cache, React Flow, Konva]
  end
  subgraph Server["Server process (FastAPI, never imports torch) — the only DB writer"]
    API[api routers: validate → call domain / submit activity]
    DOM[domain: projects, media, labels, workflow, datasets, models]
    WQ[write queue: short transactions]
    SCH[scheduler: queues, priorities, positions]
    EV[event log + SSE]
    DB[(SQLite WAL)]
    BLOB[(blob store on disk)]
  end
  subgraph Workers["Worker processes (ML envs)"]
    RUN[activity runner: loads models once, runs DAG per item]
    SAM[resident SAM service]
  end
  UI -- REST /api/v1 --> API
  UI <-- SSE /api/v1/events --> EV
  API --> DOM --> WQ --> DB
  DOM --> BLOB
  API --> SCH
  SCH -- spec.json --> RUN
  RUN -- JSON lines on stdout --> SCH --> WQ
  RUN --> BLOB
  UI -- prompt points/box --> API --> SAM
```

## 2. Backend layers (bottom-up; imports only go downward — rule test)

| Layer | Package | Responsibility |
|---|---|---|
| core | `core/` | Config, paths (long-path safe), errors, atomic writes, logging, device detection, process-tree kill (Windows job objects) |
| storage | `storage/` | SQLAlchemy models, write queue, migrations, repositories, cursor pagination, blob store |
| activities | `activities/` | Activity model (processing queue), scheduler, queues, persistence, worker launcher (resolves the interpreter of the activity's ML env), event log |
| domain | `projects/`, `media/`, `labels/`, `workflow/`, `curation/`, `datasets/`, `training/`, `models/`, `exchange/` | Business rules |
| workers | `workers/` | Entry scripts run in subprocesses; import only stdlib, numpy, ML libs and the pure `media/` and `workflow/` libraries (see [07-block-execution.md](07-block-execution.md)), never the server; **never open the DB** |
| web | `web/` | FastAPI app, routers (no logic), SSE, static frontend, localhost guard |
| cli | `cli/` | `vwb` command: serve, import, predict, export, train (same domain calls as the API) |

## 3. Storage

- **SQLite in WAL mode** through SQLAlchemy 2 + Alembic. **The server process is the only writer**:
  workers report results on stdout and in files; the server commits them through one write queue
  with short, batched transactions and `busy_timeout`. Reads are concurrent.
- PostgreSQL is **not** supported in v1 (it doubles the test matrix); the repository layer keeps it
  possible later.
- **Blob store**: originals, thumbnails, tile pyramids, masks, weights, exports; content-addressed
  by SHA-256 with a 2-level fan-out (`ab/cd/<hash>`) to keep folders small on Windows.
- **Cache**: disposable (embeddings, block outputs, SAM image embeddings); size cap with LRU cleanup
  and a "Clear cache" action.
- Workspace: one server per workspace (OS lock), backups before migrations, `format_version`. The
  workspace must not live in a cloud-synced folder (OneDrive/Dropbox break SQLite locking) — checked
  at setup with a warning.

### 3.1 Core entities

```mermaid
erDiagram
  PROJECT ||--o{ WORKFLOW_VERSION : has
  WORKFLOW_VERSION ||--o{ BLOCK : "pins type@version"
  PROJECT ||--o{ CLASS : catalog
  BLOCK ||--o{ CLASS_SET_MEMBER : "slot classes"
  PROJECT ||--o{ TASK : contains
  TASK ||--o{ ITEM : contains
  TASK ||--o{ JOB : "split into"
  JOB ||--o{ ITEM : "covers (range)"
  TASK ||--o| VIDEO : "source"
  VIDEO ||--o{ ITEM : frames
  GROUP ||--o{ ITEM : groups
  ITEM ||--o{ REGION : has
  REGION ||--o{ REGION : "parent of (cascade)"
  REGION ||--o{ LABEL : "classified by"
  ITEM ||--o{ LABEL : "image-level"
  ITEM ||--o{ SUGGESTION : "per block, per run"
  BLOCK ||--o{ DATASET_VERSION : "training data for"
  DATASET_VERSION ||--o{ SPLIT_MEMBER : "item → split (frozen)"
  DATASET_VERSION ||--o{ TRAINING_RUN : trains
  TRAINING_RUN ||--o| MODEL_VERSION : produces
  BLOCK ||--o{ MODEL_VERSION : "slot of"
  ACTIVITY ||--o{ EVENT : emits
```

- **TASK**: project, name, source (folder / upload / video), job size, created_at.
- **JOB** (annotation job): task, ordered item range, stage (annotation / validation / accepted),
  state (new / in progress / completed / rejected), assignee (optional text), comments, updated_at.
- **REGION**: stable id, item, block, optional `parent_region_id`, geometry (box / polygon with
  holes / RLE mask), revision, provenance, attributes, flags (occluded, difficult), track id.
- **LABEL**: class for an item (image-level) or a region; provenance (human, accepted, corrected,
  model, rejected); revision; `workflow_version_id`, `block_id`; `stale` flag.
- **SUGGESTION**: same shape as region + label, with `run_id`, model version, score; never counted
  as a label.
- **GROUP**: `kind = video | near_duplicate | user`, source parameters; items reference one group.
- Writes with a stale revision fail with `409 label_conflict`.

### 3.2 Cascades

A classifier slot after a Crop block trains on crops of **parent regions** reviewed by a person.
Child labels reference the parent region id. When the parent region is edited, its child labels
become **stale** (shown for re-check), never deleted. Crops are recomputed on demand from region
geometry + Crop parameters (deterministic) and cached. Dataset versions snapshot region geometry and
label revisions, so a frozen dataset never changes.

## 4. Pagination (requirement 27)

- **Keyset/cursor** pagination on every list endpoint: `?limit=&cursor=&sort=&filter=`; response
  `{items, next_cursor, total, total_is_estimate}`.
- Sortable keys are a **whitelist** per endpoint, each backed by a composite index `(key, id)`.
  Score-based orders (uncertainty, similarity) read from materialised tables written by the activity that
  computed them (e.g. an active-learning round), never from live computation.
- Frontend: TanStack Query infinite queries + TanStack Virtual; cursor in the URL.
- Huge images: tile pyramid served on demand; the annotator renders only visible tiles.
- Many objects per image: canvas layers with culling; label lists virtualized.

## 5. Activities (processing queue) and workers (requirements 26, 38, 39)

- **Queues**: `light` (2 concurrent), `io` (import/decode, 1), `net` (downloads, 1), `cpu` (1 heavy),
  `gpu:N` (1 heavy per GPU). The queue is **chosen at submit time** (GPU if available and the activity
  supports it, otherwise CPU) and shown on the activity; it does not change while waiting.
- **Order**: priority (interactive > normal > background), then **position** within the queue;
  `PATCH /activities/{id}/position` reorders waiting activities. Dependencies (`after: activity_id`) are respected.
- **Resident SAM service**: a small long-lived worker outside the queue, with a GPU memory budget.
  When a training activity holds the GPU and the budget does not fit, SAM falls back to CPU (MobileSAM)
  and the annotator says so.
- **Persistence**: activities table. On restart waiting activities stay queued; running ones become
  `interrupted` with Resume / Discard.
- **Resume levels** per model family manifest: `exact` (optimizer, scheduler, RNG, epoch), `epoch`
  (restart the interrupted epoch), `no`. The UI states the level. Batch predict resumes per item.
- **Cancel**: `cancel` file in the activity folder, polled between items/batches/steps; if the worker
  does not stop within a grace period, the process tree is killed. Heartbeat comes from a separate
  thread (so long dataset loading is not mistaken for a hang); watchdog kills after 120 s without
  heartbeat.
- **Worker protocol**: stdout JSON lines `{v, type, ts, activity, ...}` — `hello, log, warning,
  progress (≤2/s), heartbeat, epoch, result, done, error`.
- **ML environments**: each model family manifest declares its environment (`base-cpu`,
  `base-cuda`, or a family env when its pins conflict, e.g. a specific Ultralytics or SAM 2 build).
  Environments are created on demand with a pinned constraints file; the launcher resolves the
  interpreter path.

## 6. Events (SSE)

- Every state change (activity progress, data changed) appends to an **event log** with a monotonic id;
  `/api/v1/events` streams them and supports `Last-Event-ID` replay after reconnect.
- Progress events are coalesced (≤2/s per activity).
- One SSE connection per browser: one tab is leader and shares events with others through
  `BroadcastChannel` (avoids the per-origin connection limit).
- The UI invalidates TanStack Query caches on events.

## 7. Devices (requirement 19)

- Detection at startup and on demand: CUDA (count, memory, capability), Apple MPS, CPU cores.
- `device=auto|cpu|cuda:N|mps`; `auto` explains its choice in the activity.
- Every feature has a CPU path with smaller defaults (MobileSAM, small detectors). GPU-only extras
  are documented in the GPU issue with self-contained instructions.

## 8. API

- REST `/api/v1`, OpenAPI generated; the TypeScript client and types are generated from it.
- Request bodies reject unknown fields; errors `{code, detail, params}`; one table maps codes to
  HTTP status.
- Writing routes take the project's in-process write lock; long work is always an activity (`202`).

## 9. Migrations

Alembic for the DB; a migrator registry for workflow JSON, block manifests and archive formats; all
migrations tested from fixtures of every released version. A newer workspace or archive is refused
with an explanation.

## 10. Security

- Binds to `127.0.0.1`; host/origin guard; optional token when exposed on a LAN.
- Safe paths, archive extraction with zip-slip protection and size limits; upload type sniffing;
  image decoding with pixel limits.
- Weights: `safetensors` preferred; `torch.load(weights_only=True)`. Formats that require full
  unpickling (e.g. Ultralytics `.pt`) are loaded **only inside a worker**, after an explicit warning
  that the file must come from a trusted source.
- Secrets (model hub tokens) in the OS keyring, never in files or logs.
- Dependency and licence audit in CI (`pip-audit`, `pip-licenses`, `npm audit`); SHA-pinned Actions.
