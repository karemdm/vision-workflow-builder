"""Compute device detection without importing torch: CPU, RAM, NVIDIA GPUs and Apple MPS."""

import os
import platform
import shutil
import subprocess
import sys
from dataclasses import dataclass

import psutil

NVIDIA_SMI = "nvidia-smi"
NVIDIA_QUERY = "--query-gpu=index,name,memory.total,compute_cap"
NVIDIA_TIMEOUT_SECONDS = 5.0


@dataclass(frozen=True)
class CpuInfo:
    """CPU description.

    Attributes:
        logical_cores: Number of logical cores.
        physical_cores: Number of physical cores, when known.
    """

    logical_cores: int
    physical_cores: int | None


@dataclass(frozen=True)
class CudaGpu:
    """One CUDA GPU reported by ``nvidia-smi``.

    Attributes:
        index: Device index.
        name: Marketing name.
        memory_total_mib: Total memory in MiB.
        compute_capability: Compute capability such as ``8.6``, empty when unknown.
    """

    index: int
    name: str
    memory_total_mib: int
    compute_capability: str


@dataclass(frozen=True)
class DeviceReport:
    """Everything detected about the machine.

    Attributes:
        cpu: CPU information.
        memory_total_bytes: Total RAM in bytes.
        cuda_gpus: CUDA GPUs, empty when none or when ``nvidia-smi`` is missing.
        mps_available: Whether Apple Metal (MPS) is expected to be available.
    """

    cpu: CpuInfo
    memory_total_bytes: int
    cuda_gpus: tuple[CudaGpu, ...]
    mps_available: bool


def detect_cpu() -> CpuInfo:
    """Detect CPU cores.

    Returns:
        Logical and physical core counts.
    """
    return CpuInfo(logical_cores=os.cpu_count() or 1, physical_cores=psutil.cpu_count(logical=False))


def parse_cuda_row(row: str) -> CudaGpu | None:
    """Parse one CSV line of ``nvidia-smi``.

    Args:
        row: Line such as ``0, NVIDIA GeForce RTX 3060, 12288, 8.6``.

    Returns:
        The GPU, or ``None`` when the line is malformed.
    """
    fields = [item.strip() for item in row.split(",")]
    if len(fields) < 3 or not fields[0].isdigit() or not fields[2].isdigit():
        return None
    capability = fields[3] if len(fields) > 3 and fields[3][:1].isdigit() else ""
    return CudaGpu(int(fields[0]), fields[1], int(fields[2]), capability)


def detect_cuda() -> tuple[CudaGpu, ...]:
    """Detect NVIDIA GPUs by calling ``nvidia-smi`` with a timeout.

    Returns:
        The GPUs found; empty when the tool is missing, fails or times out.
    """
    executable = shutil.which(NVIDIA_SMI)
    if executable is None:
        return ()
    command = [executable, NVIDIA_QUERY, "--format=csv,noheader,nounits"]
    try:
        completed = subprocess.run(  # noqa: S603
            command, capture_output=True, text=True, timeout=NVIDIA_TIMEOUT_SECONDS, check=False
        )
    except (OSError, subprocess.SubprocessError):
        return ()
    if completed.returncode != 0:
        return ()
    rows = (parse_cuda_row(line) for line in completed.stdout.splitlines() if line.strip())
    return tuple(gpu for gpu in rows if gpu is not None)


def detect_mps() -> bool:
    """Detect Apple silicon, where the MPS backend can be used.

    Returns:
        ``True`` on macOS with an ARM processor.
    """
    return sys.platform == "darwin" and platform.machine() == "arm64"


def detect_devices() -> DeviceReport:
    """Run every detector (no caching).

    Returns:
        A fresh report.
    """
    return DeviceReport(
        cpu=detect_cpu(),
        memory_total_bytes=int(psutil.virtual_memory().total),
        cuda_gpus=detect_cuda(),
        mps_available=detect_mps(),
    )


class DeviceCache:
    """Holds the last device report until a refresh is requested."""

    def __init__(self) -> None:
        """Create an empty cache."""
        self._report: DeviceReport | None = None

    def get(self, *, refresh: bool = False) -> DeviceReport:
        """Return the cached report, detecting it when missing or when a refresh is requested.

        Args:
            refresh: Detect again even when a report is cached.

        Returns:
            The device report.
        """
        if refresh or self._report is None:
            self._report = detect_devices()
        return self._report


DEFAULT_CACHE = DeviceCache()


def get_devices(*, refresh: bool = False) -> DeviceReport:
    """Return the process-wide cached device report.

    Args:
        refresh: Detect again instead of using the cache.

    Returns:
        The device report.
    """
    return DEFAULT_CACHE.get(refresh=refresh)
