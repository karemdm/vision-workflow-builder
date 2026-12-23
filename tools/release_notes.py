"""Assemble release notes from the change fragments in ``changes/``."""

import argparse
import sys
from collections.abc import Sequence
from pathlib import Path

FRAGMENT_TYPES: dict[str, str] = {
    "feature": "Features",
    "fix": "Fixes",
    "change": "Changes",
    "docs": "Documentation",
}
IGNORED_NAMES = frozenset({"README.md"})


def parse_fragment_name(path: Path) -> tuple[str, str] | None:
    """Split a fragment file name into its topic and type.

    Args:
        path: Fragment path named ``<topic>.<type>.md``.

    Returns:
        The ``(topic, type)`` pair, or ``None`` when the name is not a valid fragment name.
    """
    if path.name in IGNORED_NAMES or path.suffix != ".md":
        return None
    topic, _, fragment_type = path.stem.rpartition(".")
    if not topic or fragment_type not in FRAGMENT_TYPES:
        return None
    return topic, fragment_type


def collect_fragments(folder: Path) -> dict[str, list[str]]:
    """Read every valid fragment of a folder, grouped by type.

    Args:
        folder: Folder holding the ``<topic>.<type>.md`` files.

    Returns:
        Mapping of fragment type to the stripped fragment texts, sorted by file name.
    """
    grouped: dict[str, list[str]] = {name: [] for name in FRAGMENT_TYPES}
    for path in sorted(folder.glob("*.md")):
        parsed = parse_fragment_name(path)
        if parsed is None:
            continue
        text = path.read_text(encoding="utf-8").strip()
        if text:
            grouped[parsed[1]].append(text)
    return grouped


def render_notes(version: str, grouped: dict[str, list[str]]) -> str:
    """Render grouped fragments as Markdown release notes.

    Args:
        version: Release version, for example ``v0.1.0``.
        grouped: Fragment texts grouped by type, as returned by ``collect_fragments``.

    Returns:
        Markdown text with one section per non-empty type.
    """
    lines = [f"# {version}", ""]
    for fragment_type, title in FRAGMENT_TYPES.items():
        entries = grouped.get(fragment_type, [])
        if not entries:
            continue
        lines.append(f"## {title}")
        lines.append("")
        lines.extend(f"- {entry.replace(chr(10), chr(10) + '  ')}" for entry in entries)
        lines.append("")
    if len(lines) == 2:
        lines.extend(["No user-visible changes.", ""])
    return "\n".join(lines)


def main(argv: Sequence[str] | None = None) -> int:
    """Print release notes for a version.

    Args:
        argv: Command-line arguments; defaults to ``sys.argv[1:]``.

    Returns:
        Process exit code (0 on success).
    """
    parser = argparse.ArgumentParser(description="Build release notes from changes/*.md fragments.")
    parser.add_argument("version", help="Release version, for example v0.1.0")
    parser.add_argument("--changes-dir", type=Path, default=Path("changes"))
    parser.add_argument("--output", type=Path, default=None, help="Write to a file instead of stdout")
    args = parser.parse_args(argv)
    notes = render_notes(args.version, collect_fragments(args.changes_dir))
    if args.output is None:
        sys.stdout.write(notes)
    else:
        args.output.write_text(notes, encoding="utf-8")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
