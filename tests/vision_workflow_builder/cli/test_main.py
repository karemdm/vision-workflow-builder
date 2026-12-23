"""Tests for vision_workflow_builder.cli.main."""

import pytest

from vision_workflow_builder.cli.main import PROGRAM_NAME, build_parser, main


def test_build_parser_uses_program_name() -> None:
    """The parser is named after the command."""
    assert build_parser().prog == PROGRAM_NAME


def test_main_without_command_prints_help(capsys: pytest.CaptureFixture[str]) -> None:
    """Running without a command prints help and succeeds."""
    assert main([]) == 0
    assert PROGRAM_NAME in capsys.readouterr().out


def test_main_version_exits(capsys: pytest.CaptureFixture[str]) -> None:
    """``--version`` prints the version and exits with code 0."""
    with pytest.raises(SystemExit) as raised:
        main(["--version"])
    assert raised.value.code == 0
    assert PROGRAM_NAME in capsys.readouterr().out
