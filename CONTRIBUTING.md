# Contributing

## Branches and worktrees

- `main` is protected; never commit to it directly.
- One branch per topic, named `<type>/<topic>` (`feat/workflow-engine`, `fix/job-cancel`, `chore/ci`).
- Work in a git worktree per branch under `Desktop/vision-workflow-builder-worktrees/<branch>`;
  remove it after the merge. See [docs/dev/DEVELOPMENT.md](docs/dev/DEVELOPMENT.md).

## Commits and pull requests

- [Conventional Commits](https://www.conventionalcommits.org/): `feat:`, `fix:`, `docs:`, `chore:`,
  `refactor:`, `test:`, `ci:`; optional scope, imperative subject.
- Add a change fragment in `changes/` for user-visible changes (see `changes/README.md`).
- **Rebase merge only**; keep history linear. Auto-merge is enabled once the required checks pass.
- Do not add AI attribution lines (such as co-author trailers or "generated with" footers) to
  commits or pull request descriptions.

## Required checks

The fast CI must be green before merge: `ruff check`, `ruff format --check`, `mypy`, the rule tests
and unit tests with coverage (Python, Ubuntu and Windows), and for the frontend lint, typecheck,
unit tests with coverage and build. Slow checks run nightly and open an issue on failure.

Run locally before pushing: `python -m ruff format . && python -m ruff check . && python -m mypy && python -m pytest -n auto`.

## Code rules

The rules (no nested functions, no duplicated bodies, docstrings with Args/Returns, English only,
size limits, mirror tests, coverage at least 80 %, i18n parity, colour tokens, layer imports) are
defined in [docs/design/05-engineering.md](docs/design/05-engineering.md) section 2 and enforced by
tests in `tests/rules/`. Fix the code, do not add baseline entries.
