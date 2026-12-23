"""System endpoints: health, version and compute devices."""

from fastapi import APIRouter, Depends

from vision_workflow_builder.core.config import Settings
from vision_workflow_builder.core.devices import DeviceReport, get_devices
from vision_workflow_builder.core.version import resolve_version
from vision_workflow_builder.web.dependencies import get_settings
from vision_workflow_builder.web.schemas import HealthResponse, VersionResponse

API_VERSION = "v1"

router = APIRouter(prefix="/api/v1")


@router.get("/health")
async def get_health(settings: Settings = Depends(get_settings)) -> HealthResponse:  # noqa: B008
    """Report that the server is alive.

    Args:
        settings: Application settings.

    Returns:
        Status and the cloud-sync warning flag of the workspace.
    """
    return HealthResponse(status="ok", workspace_cloud_sync=settings.cloud_sync_provider())


@router.get("/system/version")
async def get_version() -> VersionResponse:
    """Report the application version.

    Returns:
        The application and API versions.
    """
    return VersionResponse(version=resolve_version(), api=API_VERSION)


@router.get("/system/devices")
def get_system_devices(refresh: bool = False) -> DeviceReport:
    """Report CPU, RAM and GPUs.

    A plain function so FastAPI runs it in a worker thread: detection may call ``nvidia-smi``.

    Args:
        refresh: Detect again instead of using the cached report.

    Returns:
        The device report.
    """
    return get_devices(refresh=refresh)
