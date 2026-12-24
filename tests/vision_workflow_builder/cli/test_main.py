"""Tests for vision_workflow_builder.cli.main."""

from pathlib import Path
from typing import Any

import pytest

from vision_workflow_builder.cli import main as main_module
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


def test_serve_runs_uvicorn_with_overrides(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    """``serve`` builds the app from settings plus flags and starts uvicorn."""
    captured: dict[str, Any] = {}

    def fake_run(app: object, **options: Any) -> None:
        captured.update(options, app=app)

    monkeypatch.setattr(main_module, "run_server", fake_run)
    monkeypatch.setattr(main_module, "port_in_use", lambda host, port: False)
    monkeypatch.delenv("VWB_PORT", raising=False)
    code = main(["serve", "--port", "9100", "--workspace", str(tmp_path), "--log-level", "debug"])
    assert code == 0
    assert (captured["host"], captured["port"], captured["log_level"]) == ("127.0.0.1", 9100, "debug")
    assert captured["timeout_graceful_shutdown"] == main_module.SHUTDOWN_GRACE_SECONDS
    assert captured["access_log"] is False
    assert captured["open_url"] == "http://127.0.0.1:9100"
    assert captured["app"].state.settings.workspace_dir == tmp_path


def test_serve_access_log_and_no_open_flags(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    """``--access-log`` turns on the per-request log and ``--no-open`` keeps the browser closed."""
    captured: dict[str, Any] = {}
    monkeypatch.setattr(main_module, "run_server", lambda app, **options: captured.update(options))
    monkeypatch.setattr(main_module, "port_in_use", lambda host, port: False)
    monkeypatch.delenv("VWB_ACCESS_LOG", raising=False)
    assert main(["serve", "--workspace", str(tmp_path), "--access-log", "--no-open"]) == 0
    assert captured["access_log"] is True
    assert captured["open_url"] is None


def test_serve_rejects_invalid_settings(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    """An invalid port prints a message and returns exit code 2 without starting a server."""
    monkeypatch.setattr(main_module, "run_server", lambda *args, **kwargs: pytest.fail("started"))
    assert main(["serve", "--port", "0"]) == 2
    assert "Invalid settings" in capsys.readouterr().out


def test_serve_reports_a_busy_port_in_english(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    """A taken port prints a plain message and exits with code 2 instead of starting uvicorn."""
    monkeypatch.setattr(main_module, "run_server", lambda *args, **kwargs: pytest.fail("started"))
    monkeypatch.setattr(main_module, "port_in_use", lambda host, port: True)
    assert main(["serve", "--port", "9200"]) == 2
    assert "Port 9200 is already in use" in capsys.readouterr().out
