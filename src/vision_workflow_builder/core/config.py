"""Application settings: defaults, ``VWB_*`` environment overrides and cloud-sync detection."""

import os
from collections.abc import Mapping
from pathlib import Path
from typing import Annotated, Any, Literal

import platformdirs
from pydantic import BaseModel, ConfigDict, Field, field_validator

APP_NAME = "vision-workflow-builder"
ENV_PREFIX = "VWB_"
TRUE_WORDS = frozenset({"1", "true", "yes", "on"})
DEFAULT_HOST = "127.0.0.1"
DEFAULT_PORT = 8765
LOCAL_HOSTS: tuple[str, ...] = ("localhost", "127.0.0.1", "::1")
DEV_ORIGINS: frozenset[str] = frozenset({"http://localhost:5173", "http://127.0.0.1:5173"})
WILDCARD_BIND_HOSTS = frozenset({"0.0.0.0", "::", ""})  # noqa: S104

CLOUD_FOLDER_MARKERS: tuple[tuple[str, str], ...] = (
    ("onedrive", "OneDrive"),
    ("dropbox", "Dropbox"),
    ("icloud", "iCloud"),
    ("mobile documents", "iCloud"),
    ("com~apple~clouddocs", "iCloud"),
    ("google drive", "Google Drive"),
    ("googledrive", "Google Drive"),
    ("my drive", "Google Drive"),
)
CLOUD_ENVIRONMENT_ROOTS: tuple[tuple[str, str], ...] = (
    ("OneDrive", "OneDrive"),
    ("OneDriveConsumer", "OneDrive"),
    ("OneDriveCommercial", "OneDrive"),
)

LogLevel = Literal["CRITICAL", "ERROR", "WARNING", "INFO", "DEBUG"]


def default_workspace() -> Path:
    """Return the default workspace folder in the user's data directory.

    Returns:
        The platform-specific user data folder of the application.
    """
    return Path(platformdirs.user_data_dir(APP_NAME, appauthor=False))


class Settings(BaseModel):
    """Runtime settings of the server.

    Attributes:
        workspace_dir: Folder with the database, blobs and caches.
        host: Interface the server binds to.
        port: TCP port.
        allowed_hosts: Host names accepted by the host/origin guard.
        log_level: Minimum log level.
        log_json: Write logs as JSON lines.
        access_log: Log every HTTP request (off by default).
    """

    model_config = ConfigDict(frozen=True, extra="forbid")

    workspace_dir: Path = Field(default_factory=default_workspace)
    host: str = DEFAULT_HOST
    port: Annotated[int, Field(ge=1, le=65535)] = DEFAULT_PORT
    allowed_hosts: tuple[str, ...] = LOCAL_HOSTS
    log_level: LogLevel = "INFO"
    log_json: bool = False
    access_log: bool = False

    @field_validator("log_level", mode="before")
    @classmethod
    def _normalise_level(cls, value: Any) -> Any:  # noqa: ANN401
        """Accept log levels in any letter case.

        Args:
            value: Raw value.

        Returns:
            The upper-cased text when ``value`` is a string, otherwise the value.
        """
        return value.upper() if isinstance(value, str) else value

    @field_validator("allowed_hosts", mode="after")
    @classmethod
    def _normalise_hosts(cls, value: tuple[str, ...]) -> tuple[str, ...]:
        """Lower-case host names and strip brackets from IPv6 literals.

        Args:
            value: Host names.

        Returns:
            Normalised names without empty entries.
        """
        return tuple(item.strip().strip("[]").lower() for item in value if item.strip())

    @property
    def effective_allowed_hosts(self) -> frozenset[str]:
        """Allowed host names, including the bind host unless it is a wildcard address.

        Returns:
            The set of accepted host names.
        """
        hosts = set(self.allowed_hosts)
        bind = self.host.strip("[]").lower()
        if bind not in WILDCARD_BIND_HOSTS:
            hosts.add(bind)
        return frozenset(hosts)

    @property
    def allowed_origins(self) -> frozenset[str]:
        """Origins accepted by the guard: the app's own origin plus the Vite dev origin.

        Returns:
            Normalised ``scheme://host:port`` origins (lower case, IPv6 hosts in brackets).
        """
        own = {
            f"http://[{host}]:{self.port}" if ":" in host else f"http://{host}:{self.port}"
            for host in self.effective_allowed_hosts
        }
        return frozenset(own | DEV_ORIGINS)

    def cloud_sync_provider(self, environ: Mapping[str, str] | None = None) -> str | None:
        """Tell whether the workspace is inside a cloud-synced folder.

        Args:
            environ: Environment variables to inspect; ``None`` uses ``os.environ``.

        Returns:
            The provider name (for example ``OneDrive``) or ``None``.
        """
        return detect_cloud_sync(self.workspace_dir, environ)


def _provider_from_names(path: Path) -> str | None:
    """Find a cloud provider from the folder names of a path.

    Args:
        path: Absolute path.

    Returns:
        The provider name or ``None``.
    """
    for part in path.parts:
        lowered = part.lower()
        for marker, provider in CLOUD_FOLDER_MARKERS:
            if lowered.startswith(marker):
                return provider
    return None


def _provider_from_environment(path: Path, environ: Mapping[str, str]) -> str | None:
    """Find a cloud provider from environment variables that point to sync roots.

    Args:
        path: Absolute path.
        environ: Environment variables.

    Returns:
        The provider name or ``None``.
    """
    for variable, provider in CLOUD_ENVIRONMENT_ROOTS:
        root = environ.get(variable)
        if root and path.is_relative_to(Path(root)):
            return provider
    return None


def detect_cloud_sync(path: Path, environ: Mapping[str, str] | None = None) -> str | None:
    """Detect a cloud-synced location by folder names and sync-root environment variables.

    Args:
        path: Folder to check.
        environ: Environment variables; ``None`` uses ``os.environ``.

    Returns:
        The provider name (OneDrive, Dropbox, iCloud, Google Drive) or ``None``.
    """
    absolute = Path(os.path.abspath(path))
    variables = os.environ if environ is None else environ
    return _provider_from_names(absolute) or _provider_from_environment(absolute, variables)


def load_settings(environ: Mapping[str, str] | None = None) -> Settings:
    """Build settings from defaults and ``VWB_*`` environment variables.

    Recognised variables: ``VWB_WORKSPACE_DIR``, ``VWB_HOST``, ``VWB_PORT``, ``VWB_ALLOWED_HOSTS``
    (comma-separated), ``VWB_LOG_LEVEL``, ``VWB_LOG_JSON`` (``1``/``true``/``yes``/``on``).

    Args:
        environ: Environment variables; ``None`` uses ``os.environ``.

    Returns:
        The validated settings.
    """
    variables = os.environ if environ is None else environ
    values: dict[str, Any] = {}
    for field in ("workspace_dir", "host", "port", "log_level"):
        raw = variables.get(f"{ENV_PREFIX}{field.upper()}")
        if raw:
            values[field] = raw
    hosts = variables.get(f"{ENV_PREFIX}ALLOWED_HOSTS")
    if hosts:
        values["allowed_hosts"] = tuple(item.strip() for item in hosts.split(",") if item.strip())
    for field in ("log_json", "access_log"):
        flag = variables.get(f"{ENV_PREFIX}{field.upper()}")
        if flag:
            values[field] = flag.strip().lower() in TRUE_WORDS
    return Settings.model_validate(values)


def with_overrides(settings: Settings, **changes: Any) -> Settings:  # noqa: ANN401
    """Return a validated copy of settings with some fields replaced.

    Args:
        settings: Original settings.
        **changes: Field values to replace; ``None`` values are ignored.

    Returns:
        The new settings.
    """
    updates = {key: value for key, value in changes.items() if value is not None}
    return Settings.model_validate({**settings.model_dump(), **updates})
