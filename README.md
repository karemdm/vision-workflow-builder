# Vision Workflow Builder

Vision Workflow Builder is a local-first web application for building computer vision pipelines as
visual block workflows. You load images and videos, assemble detection, segmentation and
classification flows from blocks, annotate with SAM assistance, and use active and continual learning
to decide what to label next, then train, evaluate and export models. The server is light (no
`torch`); heavy ML work runs in isolated workers. See the [design documents](docs/design/) for the
architecture, UX and roadmap.

**Status: pre-alpha.** Interfaces, file formats and the UI change without notice. Nothing is
released yet; the first target is `v0.1.0` (phase 1 in [the plan](docs/design/05-engineering.md)).

## Quick start (users)

Requires Python 3.12 or 3.13.

```bash
python -m venv .venv
python -m pip install vision-workflow-builder   # once a release is published
vwb --help
```

Until the first release, use the developer setup below.

## Quick start (developers)

See [docs/dev/DEVELOPMENT.md](docs/dev/DEVELOPMENT.md) for the shared virtual environment and
worktree workflow. In short:

```bash
python -m pip install -e ".[dev]"       # a private venv is fine outside the team setup
python -m ruff format . && python -m ruff check .
python -m mypy
python -m pytest -n auto
```

Frontend (when `frontend/` exists): `cd frontend && pnpm install && pnpm lint && pnpm typecheck && pnpm test`.

Contributions: [CONTRIBUTING.md](CONTRIBUTING.md). GPU testing: [docs/dev/GPU_TASKS.md](docs/dev/GPU_TASKS.md). Current plan: [docs/dev/PHASE3_PLAN.md](docs/dev/PHASE3_PLAN.md).

## Licence

Apache-2.0, see [LICENSE](LICENSE).
