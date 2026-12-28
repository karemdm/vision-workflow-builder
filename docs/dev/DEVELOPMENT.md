# Development guide

## Layout on disk

Everything lives on the Desktop, outside any OneDrive-synced folder (sync corrupts `.git`,
virtual environments and `node_modules`).

| Path | Purpose |
|---|---|
| `Desktop/vision-workflow-builder` | Main checkout (`main`) |
| `Desktop/vision-workflow-builder-worktrees/<branch>` | One worktree per branch |
| `Desktop/vision-workflow-builder-venv` | Shared Python venv for all worktrees |
| `Desktop/vwb-datasets` | Public test datasets (never inside the repo) |

## Shared virtual environment

One venv serves every worktree. The package is **not** installed editable (an editable install
points to a single checkout). Instead `pytest` uses `pythonpath = ["src", "."]`, and the app runs as
`python -m vision_workflow_builder`. Always call the venv interpreter explicitly:

```powershell
$py = "$HOME\Desktop\vision-workflow-builder-venv\Scripts\python.exe"   # Linux/macOS: .../bin/python
& $py -m pytest -n auto
```

Do not `pip install` into it ad hoc; add the dependency to `pyproject.toml` (with bounds) and
rebuild the venv with `pip install ".[dev]"` followed by `pip uninstall vision-workflow-builder`.

## Worktrees

```bash
git worktree add ../vision-workflow-builder-worktrees/feat-x -b feat/x origin/main
# ... work, commit, push, merge ...
git worktree remove ../vision-workflow-builder-worktrees/feat-x
git branch -d feat/x
git worktree prune
```

## Frontend

Node 22+ and pnpm 10 are required: install pnpm once with `npm install -g pnpm@10`, or run every
command through `npx pnpm@10 ...` (for example `npx pnpm@10 install --frozen-lockfile`) without a global
install. All worktrees share one global content-addressable store, so extra worktrees cost little disk. `cd frontend && pnpm install --frozen-lockfile`.

Browser floor: the colour tokens use CSS `light-dark()`, so the app needs Chrome or Edge 123, Firefox 120 or
Safari 17.5 (March 2024) or newer. Older browsers show the page without theme colours; the project does not
add a fallback. The theme is applied before first paint by `frontend/public/theme-init.js`.

## Commands

| Task | Command |
|---|---|
| Format and lint | `python -m ruff format . && python -m ruff check .` |
| Types (src only) | `python -m mypy` |
| Tests | `python -m pytest -n auto` (add `-m "slow or ml"` or `-m gpu` for marked tests) |
| Coverage | `python -m pytest -n auto --cov` (gate: 80 %) |
| Run the app | `python -m vision_workflow_builder` |
| Frontend | `pnpm lint`, `pnpm typecheck`, `pnpm test:coverage`, `pnpm build` |
| Release notes preview | `python tools/release_notes.py v0.0.0` |
| End-to-end smoke | `pnpm e2e` in `frontend/` (see below) |

## End-to-end smoke

`frontend/e2e/` holds one Playwright smoke of slice 1: it creates a project, imports a model and three images,
runs the Predict block and checks the regions on the Results tab. `pnpm e2e` builds the app into the Python
package, starts `python -m vision_workflow_builder serve --no-open` on a free port with a fresh workspace in
`frontend/.e2e-workspace/`, and runs the smoke in Chromium (the test takes about 40 s; with the build and the
server start and stop, one to three minutes).

```bash
cd frontend
pnpm exec playwright install chromium   # once per Playwright version
E2E_PYTHON=/path/to/venv/bin/python pnpm e2e
```

On PowerShell set the interpreter with `$env:E2E_PYTHON = "C:\path\to\venv\Scripts\python.exe"` first.
`E2E_PYTHON` defaults to `python` (`python3` outside Windows); the server gets `PYTHONPATH=src`, so no editable
install is needed. `E2E_PORT` fixes the port. A failed run keeps its trace in `frontend/test-results/`
(`pnpm exec playwright show-trace <trace.zip>`). The fixtures in `frontend/tests/fixtures/e2e/` (a detector of
one class that always returns the same two boxes, and three plain PNGs) are rebuilt byte for byte with
`python -m tools.e2e_fixtures` from the repository root. The nightly workflow runs the smoke on Ubuntu.

## Cleanup routine

After each phase and before deleting a worktree:

```bash
python tools/cleanup.py --dry-run        # list caches, coverage files, dist/build
python tools/cleanup.py                  # remove them
python tools/cleanup.py --node-modules   # also frontend/node_modules
python -m pip cache purge
pnpm store prune
git worktree prune
```

`tools/cleanup.py` never touches `.git`, virtual environments or anything outside the repository.

## Cross-OS notes

- CI runs Ubuntu and Windows on every PR, macOS and Python 3.13 nightly. Use `pathlib`, never
  hard-coded separators; open files with an explicit `encoding="utf-8"`.
- Line endings are normalised by `.gitattributes`; do not change them locally.
- Windows has path-length and file-lock limits: keep worktree names short and close editors before
  removing a worktree.
- Shell snippets in docs show PowerShell and bash where they differ.
