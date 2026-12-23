# Change fragments

Every change that users or developers should know about adds **one file** here. At release time
`tools/release_notes.py` assembles them into the GitHub Release notes; the maintainer then deletes
the released fragments.

## Naming

`<branch-or-topic>.<type>.md`, for example `workflow-engine.feature.md`.

| Type | Use for |
|---|---|
| `feature` | New user-visible capability |
| `fix` | Bug fix |
| `change` | Behaviour change, deprecation, dependency or tooling change that matters to users |
| `docs` | Documentation-only change worth announcing |

## Content

One or two plain sentences in English, written for the reader of the release notes (no file names,
no internal jargon). Files named `README.md` or with another type are ignored.

Preview the notes locally with `python tools/release_notes.py v0.0.0`.
