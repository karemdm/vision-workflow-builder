"""ONNX Runtime sessions of a worker: the execution provider choice and a per-process session cache.

The provider choice lives only in ``execution_providers``: CPU for now; GPU providers are issue #18.
A worker runs one activity, so its cache keeps every session it opened, keyed by model version (the
SHA-256 of the file): several Detect nodes and every item reuse one session.

The provider filtering idea is adapted from ``open_onnx`` in karemdm/activelabel (Apache-2.0),
``training/workers/own_model.py``; the session cache is new.
"""

from collections.abc import Callable
from typing import Any

import onnxruntime

CPU_PROVIDER = "CPUExecutionProvider"
QUIET_LOG_LEVEL = 3
"""ONNX Runtime log severity: 3 keeps errors only, so warnings do not flood the worker's stderr."""

SessionLoader = Callable[[str], Any]


class ModelLoadError(Exception):
    """ONNX Runtime refused a model file; ``code`` is ``model_load_failed``."""

    code = "model_load_failed"


def execution_providers() -> list[str]:
    """Return the execution providers sessions use, in order of preference.

    Returns:
        ``["CPUExecutionProvider"]``; the GPU issue (#18) adds CUDA here when it is available.
    """
    return [provider for provider in (CPU_PROVIDER,) if provider in onnxruntime.get_available_providers()]


def open_session(path: str) -> Any:  # noqa: ANN401 - onnxruntime ships no type information
    """Open an ONNX Runtime session on the chosen providers.

    Args:
        path: Model file.

    Returns:
        The ``onnxruntime.InferenceSession``.

    Raises:
        ModelLoadError: When ONNX Runtime cannot load the file.
    """
    options = onnxruntime.SessionOptions()
    options.log_severity_level = QUIET_LOG_LEVEL
    try:
        return onnxruntime.InferenceSession(path, sess_options=options, providers=execution_providers())
    except Exception as error:  # onnxruntime raises its own exception types for every load failure
        raise ModelLoadError(f"the model cannot be loaded: {str(error)[:300]}") from error


class SessionCache:
    """Sessions opened by this process, keyed by model version."""

    def __init__(self, loader: SessionLoader = open_session) -> None:
        """Create an empty cache.

        Args:
            loader: Opens a session from a model path.
        """
        self._loader = loader
        self._sessions: dict[str, Any] = {}

    def get(self, version: str, path: str) -> Any:  # noqa: ANN401 - onnxruntime ships no type information
        """Return the session of a model version, opening it the first time.

        Args:
            version: Model version (SHA-256 of the file).
            path: Model file.

        Returns:
            The session.

        Raises:
            ModelLoadError: When the model cannot be loaded (nothing is cached then).
        """
        if version not in self._sessions:
            self._sessions[version] = self._loader(path)
        return self._sessions[version]

    def __len__(self) -> int:
        """Count the open sessions.

        Returns:
            The number of cached sessions.
        """
        return len(self._sessions)


SESSIONS = SessionCache()
"""The session cache of this worker process."""
