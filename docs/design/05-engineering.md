# 05 — Engineering: layout, rules, CI/CD, team and phases

## 1. Repository layout

```
src/vision_workflow_builder/
  core/  storage/  activities/  projects/  tasks/  media/  labels/  workflow/{engine,blocks/<category>}/
  curation/  datasets/  training/  models/  exchange/{importers,exporters,converters}/
  workers/  web/{api,events}/  cli/  locales/
frontend/
  src/{app,routes,features/<screen>,components,canvas,flow,api,i18n,theme}/
  tests/            # mirrors frontend/src
  e2e/              # Playwright
tests/vision_workflow_builder/   # mirrors src/vision_workflow_builder
tests/rules/                     # architecture and UX rule tests
docs/{design,user,dev}/
```

Each subpackage holds one concern (requirement 34); the layer rule test forbids upward imports.

## 2. Code rules (enforced by tests, not by memory)

| Rule | Limit / check | Requirement |
|---|---|---|
| No `def`/`class` inside a function | AST rule test, empty baseline | 4 |
| No duplicated function bodies (≥4 lines) | AST hash rule test | 4 |
| Docstrings with Args/Returns, full typing | ruff `D`, `DOC`, `ANN`; mypy strict; `tsc --strict` | 5 |
| English only in code, comments, docs | ruff + spelling check on identifiers/comments | 6 |
| File ≤ 1500 lines (target 800); function ≤ 150 lines (target 80); cyclomatic complexity ≤ 15 | rule test + ruff `C901` | 33 |
| Mirror tests, 1 test file per source file, same name | rule test (Python, TS/TSX; CSS is covered by component tests) | 32 |
| Coverage ≥ 80 % (branch) for Python and TS | pytest-cov, Vitest coverage | 32 |
| i18n parity en/pt, glossary, no hard-coded strings | rule test | 7 |
| Colours only from tokens; contrast AA in both themes | rule test | 7 |
| Imports at top, layers, workers isolated, server never imports torch | rule tests | 3 |

## 3. Tests

- Python: pytest, pytest-xdist, pytest-cov, httpx test client; markers `slow`, `ml`, `gpu`, `e2e`.
- Frontend: Vitest + Testing Library + MSW (mocks only here), Playwright for e2e. Screenshot matrix
  (2 themes × 2 languages × 4 viewports) runs nightly, not on every PR.
- Golden geometry tests (02 §6) and migration tests from fixtures of every release (03 §9).
- ML workers: tiny fixture models/datasets on CPU in the nightly job; GPU tests marked `gpu`.
- Abuse tests: invalid inputs, huge files, concurrent edits, cancel mid-activity, kill server mid-activity,
  back/refresh on every route, double clicks.

## 4. CI/CD (decision D6)

| Workflow | When | Content | Blocks merge? |
|---|---|---|---|
| `ci.yml` (fast, target ≤10 min) | PR | ruff, mypy, rule tests, unit tests (xdist) on Ubuntu + Windows, frontend lint/typecheck/unit/build, coverage gate | **Yes** |
| `nightly.yml` | main + schedule | macOS, Python 3.13, e2e Playwright, ML CPU tests, latest-deps job, `pip-audit`/`npm audit` | No — opens an issue on failure |
| `release.yml` | tag `v*` | Build wheel (with built frontend), GitHub Release with changelog | — |

Merge policy: **rebase merge only**, auto-merge when the fast CI is green, branch protection on
`main`. Actions pinned by SHA. No Dependabot: dependency bounds and action pins are updated by hand after review; the nightly `pip-audit` reports known vulnerabilities.

## 5. Releases (requirement 23)

`vMAJOR.MINOR.PATCH`, `0.y.z` while unstable. After each expert round: **minor** when the round brought
large fixes or features, **patch** for small fixes. Changelog from fragments in `changes/`.

## 6. Dependencies (requirement 42)

- `pyproject.toml` with lower and upper bounds (`>=x.y,<next-major`); the **server** dependencies are
  light (no torch). ML dependencies live in the **ML environments** declared by family manifests
  (03 §5), each with a tested constraints file; a family whose pins conflict gets its own env.
- `torch` installed with the right index (CPU or CUDA) by the env helper, never by a bare
  `pip install`.
- A weekly "latest deps" job warns before an upstream release breaks the bounds.
- Frontend with pnpm (lockfile; global content store — worktrees share packages, little disk).

## 7. Local environment for the team (requirements 29, 30, 35)

- **One shared dev venv** at `Desktop/vision-workflow-builder-venv` (outside the repo) with the
  server, dev and CPU ML base dependencies. The package is **not** installed editable (an editable
  install points at one checkout only): pytest uses `pythonpath = ["src"]`, the CLI runs as
  `python -m vision_workflow_builder`, and tests register entry points through a fixture. So every
  worktree tests its own code with the same venv. Extra ML envs (conflicting families) are created
  on demand under the test workspace, once.
- Worktrees under `Desktop/vision-workflow-builder-worktrees/<branch>`; removed after merge.
- Public test datasets under `Desktop/vwb-datasets/` (reuse the existing
  `datasets-teste-activelabel` and `datasets-teste-continuous-learning` first; download only what is
  missing: e.g. COCO val2017 subset, a small video, a classification set).
- Cleanup routine after each phase: `pip cache purge`, `pnpm store prune`, remove `__pycache__`,
  `.pytest_cache`, `.mypy_cache`, coverage files, stale worktrees and temp exports.

## 8. Team and governance (requirements 8–12, 18)

The manager (main model) owns decisions, merges and the backlog. Specialists are roles given to
agents with small scopes; **at most 2 agents in parallel**, on disjoint files, each on its own worktree.

| Role | Model size | Typical tasks |
|---|---|---|
| Architect, CV researcher, ML engineer | Large | Engine, scheduler, workers, SAM, training |
| Full-stack / back-end / front-end engineers | Medium | Features in a vertical slice |
| UX/UI designer | Medium | Screen specs, tokens, review of screenshots |
| QA (newcomer persona + expert persona), security | Medium | Test rounds, abuse tests, issues |
| DevOps / MLOps | Medium | CI, releases, packaging, GPU issue |
| Data scientist | Medium | Metrics, active learning, splits |
| Checkers (docs links, i18n parity, cleanup, listings) | Small | Mechanical checks |

Discussions happen as short written reviews on a PR or design doc (one round per topic), never as
parallel agents editing the same files.

## 9. Phases

| Phase | Content | Release |
|---|---|---|
| 0 | This design, approved | — |
| 1 | Skeleton: packaging, CI, rule tests, core, storage, activities queue + Activity drawer, frontend shell (routes, theme, i18n, tokens) | v0.1.0 |
| 2 | Projects + wizard (steps 1–2), data import (images, video frames), Data grid with pagination | v0.2.0 |
| 3 | Workflow editor + engine (bold blocks), test on a sample, Predict with full-image report — using foundation and imported models (no trained models exist yet) | v0.3.0 |
| — | **Expert round 1** (navigable skeleton) → issues → fixes | v0.3.x / v0.4.0 |
| 4 | Annotator + SAM, labels per block, video timeline | v0.5.0 |
| 5 | Pre-annotation, Review suggestions, Next to label (active and continual learning), Data quality | v0.6.0 |
| 6 | Dataset versions (group split, leaks), Training with resume, Results, Models | v0.7.0 |
| 7 | Export/convert, project archive, legacy project import, CLI parity | v0.8.0 |
| 7+ | Catalog phase 2: tracking, SAM 2 video propagation, embed/anomaly blocks, K-fold, more formats | v0.9.x |
| — | Expert rounds repeated until no issue remains | v0.x |
| 8 | End-to-end documentation review, diagrams, user guide (en + pt) | v1.0.0 candidate |

User and developer docs are written **in each phase** alongside the code; phase 8 reviews and
unifies them, it does not write them from scratch.

GPU work (requirement 19) is collected in one issue with self-contained steps for an agent who does
not know the project.
