"""Entry point of the ``vwb`` command."""

import argparse
from collections.abc import Sequence

from vision_workflow_builder.core.version import resolve_version

PROGRAM_NAME = "vwb"


def build_parser() -> argparse.ArgumentParser:
    """Build the top-level argument parser.

    Returns:
        The parser with every sub-command registered.
    """
    parser = argparse.ArgumentParser(prog=PROGRAM_NAME, description="Vision Workflow Builder")
    parser.add_argument("--version", action="version", version=f"%(prog)s {resolve_version()}")
    parser.add_subparsers(dest="command")
    return parser


def main(argv: Sequence[str] | None = None) -> int:
    """Run the command line.

    Args:
        argv: Arguments without the program name; ``None`` reads ``sys.argv``.

    Returns:
        The process exit code.
    """
    parser = build_parser()
    arguments = parser.parse_args(argv)
    if arguments.command is None:
        parser.print_help()
    return 0
