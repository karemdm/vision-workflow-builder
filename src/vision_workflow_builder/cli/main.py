"""Entry point of the ``vwb`` command."""

import argparse
from collections.abc import Sequence

from pydantic import ValidationError

from vision_workflow_builder.cli.server import browser_url, port_in_use, run_server
from vision_workflow_builder.core.config import load_settings, with_overrides
from vision_workflow_builder.core.logging import setup_logging
from vision_workflow_builder.core.version import resolve_version
from vision_workflow_builder.web.app import create_app

PROGRAM_NAME = "vwb"
SHUTDOWN_GRACE_SECONDS = 2


def build_parser() -> argparse.ArgumentParser:
    """Build the top-level argument parser.

    Returns:
        The parser with every sub-command registered.
    """
    parser = argparse.ArgumentParser(prog=PROGRAM_NAME, description="Vision Workflow Builder")
    parser.add_argument("--version", action="version", version=f"%(prog)s {resolve_version()}")
    commands = parser.add_subparsers(dest="command")
    serve = commands.add_parser("serve", help="Run the local web server")
    serve.add_argument("--host", help="Interface to bind (default 127.0.0.1)")
    serve.add_argument("--port", type=int, help="TCP port (default 8765)")
    serve.add_argument("--workspace", help="Workspace folder")
    serve.add_argument("--log-level", help="CRITICAL, ERROR, WARNING, INFO or DEBUG")
    serve.add_argument(
        "--open",
        action=argparse.BooleanOptionalAction,
        default=True,
        help="Open the app in the default browser once the server is ready (default: on)",
    )
    serve.add_argument(
        "--access-log",
        action="store_const",
        const=True,
        help="Log every HTTP request (off by default; also VWB_ACCESS_LOG=1)",
    )
    serve.set_defaults(handler=run_serve)
    return parser


def run_serve(arguments: argparse.Namespace) -> int:
    """Run the web server with settings from the environment and the command line.

    Args:
        arguments: Parsed ``serve`` arguments.

    Returns:
        The process exit code; ``2`` when the settings are invalid.
    """
    try:
        settings = with_overrides(
            load_settings(),
            host=arguments.host,
            port=arguments.port,
            workspace_dir=arguments.workspace,
            log_level=arguments.log_level,
            access_log=arguments.access_log,
        )
    except ValidationError as error:
        print(f"Invalid settings: {error}")
        return 2
    if port_in_use(settings.host, settings.port):
        print(
            f"Port {settings.port} is already in use on {settings.host}: another server may still be "
            "running. Stop it or choose another port with --port."
        )
        return 2
    setup_logging(settings.log_level, json_lines=settings.log_json)
    run_server(
        create_app(settings, runtime=True),
        open_url=browser_url(settings.host, settings.port) if arguments.open else None,
        host=settings.host,
        port=settings.port,
        log_level=settings.log_level.lower(),
        access_log=settings.access_log,
        timeout_graceful_shutdown=SHUTDOWN_GRACE_SECONDS,
    )
    return 0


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
    exit_code: int = arguments.handler(arguments)
    return exit_code
