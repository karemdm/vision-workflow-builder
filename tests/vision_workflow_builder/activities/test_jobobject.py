"""Tests for vision_workflow_builder.activities.jobobject."""

import logging
import subprocess
import sys

import psutil
import pytest

from vision_workflow_builder.activities import jobobject
from vision_workflow_builder.activities.jobobject import KillOnCloseJob, bind_to_server

WAIT_SECONDS = 30.0
SLEEP_CODE = "import time; time.sleep(60)"
windows_only = pytest.mark.skipif(sys.platform != "win32", reason="Job Objects exist only on Windows")


@pytest.fixture
def fresh_job(monkeypatch: pytest.MonkeyPatch) -> None:
    """Forget the server's job, so a test creates its own.

    Args:
        monkeypatch: Pytest helper.
    """
    monkeypatch.setattr(jobobject, "_JOB", None)
    monkeypatch.setattr(jobobject, "_JOB_FAILED", False)


def test_binding_does_nothing_outside_windows(monkeypatch: pytest.MonkeyPatch) -> None:
    """Other platforms rely on the workers' own parent watch, so nothing is bound and nothing is raised."""
    monkeypatch.setattr(jobobject.sys, "platform", "linux")
    assert bind_to_server(1) is False
    with pytest.raises(OSError, match="only on Windows"):
        KillOnCloseJob()


@pytest.mark.usefixtures("fresh_job")
def test_job_creation_failure_is_logged_once(
    monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    """When the job cannot be created, binding reports failure and does not try again."""
    monkeypatch.setattr(jobobject.sys, "platform", "win32")
    attempts: list[int] = []

    def refuse() -> None:
        attempts.append(1)
        raise OSError("no jobs for you")

    monkeypatch.setattr(jobobject, "KillOnCloseJob", refuse)
    with caplog.at_level(logging.WARNING):
        assert bind_to_server(1) is False and bind_to_server(2) is False
    assert attempts == [1] and caplog.text.count("could not create the worker job object") == 1


@windows_only
@pytest.mark.usefixtures("fresh_job")
def test_unbindable_process_is_reported(caplog: pytest.LogCaptureFixture) -> None:
    """A process that does not exist cannot be bound; the refusal is logged."""
    with caplog.at_level(logging.WARNING):
        assert bind_to_server(2**22 - 4) is False
    assert "could not bind worker process" in caplog.text


@windows_only
def test_closing_the_job_kills_its_processes() -> None:
    """Every process of the job ends when the job handle closes, as it does when the server dies."""
    job = KillOnCloseJob()
    with subprocess.Popen([sys.executable, "-c", SLEEP_CODE]) as process:
        watched = psutil.Process(process.pid)
        try:
            assert job.assign(process.pid) is True
            job.close()
            process.wait(WAIT_SECONDS)
        finally:
            process.kill()
    # Not ``pid_exists``: Windows hands a freed pid to the next new process, which under load can be
    # one of the other test workers' children. ``is_running`` also compares the creation time.
    assert not watched.is_running()
