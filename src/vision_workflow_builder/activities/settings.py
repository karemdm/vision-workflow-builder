"""Tunable settings of the activities layer."""

from dataclasses import dataclass

DEFAULT_HEARTBEAT_TIMEOUT_SECONDS = 120.0
DEFAULT_CANCEL_GRACE_SECONDS = 15.0
DEFAULT_MONITOR_INTERVAL_SECONDS = 0.5
DEFAULT_KILL_WAIT_SECONDS = 5.0
CANCEL_FILE_NAME = "cancel"
SPEC_FILE_NAME = "spec.json"
INPUT_FILE_NAME = "input.json"
INPUT_FILE_PARAM = "input_file"
STDERR_FILE_NAME = "worker-stderr.log"


@dataclass(frozen=True)
class LauncherSettings:
    """Timing settings of the worker launcher.

    Attributes:
        heartbeat_timeout: Seconds without any valid worker message before the watchdog kills it.
        cancel_grace: Seconds a worker has to stop after the cancel file appears.
        monitor_interval: Seconds between two checks of the watchdog and the cancel deadline.
        kill_wait: Seconds to wait for killed processes to disappear.
    """

    heartbeat_timeout: float = DEFAULT_HEARTBEAT_TIMEOUT_SECONDS
    cancel_grace: float = DEFAULT_CANCEL_GRACE_SECONDS
    monitor_interval: float = DEFAULT_MONITOR_INTERVAL_SECONDS
    kill_wait: float = DEFAULT_KILL_WAIT_SECONDS

    def __post_init__(self) -> None:
        """Reject settings that are not strictly positive.

        Raises:
            ValueError: When a value is zero or negative.
        """
        for name in ("heartbeat_timeout", "cancel_grace", "monitor_interval", "kill_wait"):
            if getattr(self, name) <= 0:
                raise ValueError(f"{name} must be positive")
