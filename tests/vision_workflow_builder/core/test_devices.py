"""Tests for vision_workflow_builder.core.devices."""

import subprocess
from typing import Any

import pytest

from vision_workflow_builder.core import devices
from vision_workflow_builder.core.devices import CudaGpu, DeviceCache, parse_cuda_row


def fake_run(stdout: str, code: int = 0) -> Any:
    """Build a replacement for ``subprocess.run``.

    Args:
        stdout: Text the fake command prints.
        code: Exit code.

    Returns:
        A callable returning a completed process.
    """
    return lambda command, **kwargs: subprocess.CompletedProcess(command, code, stdout, "")


def test_parse_cuda_row() -> None:
    """Well-formed rows parse, with and without compute capability; bad rows give None."""
    assert parse_cuda_row("0, RTX 3060, 12288, 8.6") == CudaGpu(0, "RTX 3060", 12288, "8.6")
    assert parse_cuda_row("1, Old, 2048, [N/A]") == CudaGpu(1, "Old", 2048, "")
    assert parse_cuda_row("1, Old, 2048") == CudaGpu(1, "Old", 2048, "")
    assert parse_cuda_row("garbage") is None
    assert parse_cuda_row("x, y, z") is None


def test_detect_cuda_variants(monkeypatch: pytest.MonkeyPatch) -> None:
    """The detector handles missing tool, success, failure, timeout and OS errors."""
    monkeypatch.setattr(devices.shutil, "which", lambda name: None)
    assert devices.detect_cuda() == ()
    monkeypatch.setattr(devices.shutil, "which", lambda name: "nvidia-smi")
    monkeypatch.setattr(devices.subprocess, "run", fake_run("0, A, 100, 7.5\n\nbad\n1, B, 200, 8.0\n"))
    assert [gpu.name for gpu in devices.detect_cuda()] == ["A", "B"]
    monkeypatch.setattr(devices.subprocess, "run", fake_run("", code=9))
    assert devices.detect_cuda() == ()

    def timeout(command: list[str], **kwargs: Any) -> None:
        raise subprocess.TimeoutExpired(command, 5)

    monkeypatch.setattr(devices.subprocess, "run", timeout)
    assert devices.detect_cuda() == ()

    def missing(command: list[str], **kwargs: Any) -> None:
        raise FileNotFoundError

    monkeypatch.setattr(devices.subprocess, "run", missing)
    assert devices.detect_cuda() == ()


def test_detect_mps(monkeypatch: pytest.MonkeyPatch) -> None:
    """MPS is reported only on macOS ARM."""
    monkeypatch.setattr(devices.sys, "platform", "darwin")
    monkeypatch.setattr(devices.platform, "machine", lambda: "arm64")
    assert devices.detect_mps() is True
    monkeypatch.setattr(devices.platform, "machine", lambda: "x86_64")
    assert devices.detect_mps() is False
    monkeypatch.setattr(devices.sys, "platform", "linux")
    assert devices.detect_mps() is False


def test_detect_devices_reports_cpu_and_memory() -> None:
    """A real detection returns at least one core and some RAM."""
    report = devices.detect_devices()
    assert report.cpu.logical_cores >= 1
    assert report.memory_total_bytes > 0


def test_cache_and_refresh(monkeypatch: pytest.MonkeyPatch) -> None:
    """The cache detects once and again only on refresh."""
    calls: list[int] = []
    original = devices.detect_devices

    def counting() -> devices.DeviceReport:
        calls.append(1)
        return original()

    monkeypatch.setattr(devices, "detect_devices", counting)
    cache = DeviceCache()
    first = cache.get()
    assert cache.get() is first
    assert cache.get(refresh=True) is not first
    assert len(calls) == 2
    monkeypatch.setattr(devices, "DEFAULT_CACHE", DeviceCache())
    assert devices.get_devices() is devices.get_devices()
