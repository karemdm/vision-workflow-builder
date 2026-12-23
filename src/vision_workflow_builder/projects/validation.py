"""Input checks shared by the projects and tasks services."""

from vision_workflow_builder.projects.errors import ProjectError, ProjectErrorCode
from vision_workflow_builder.projects.models import MAX_NAME_LENGTH


def clean_name(value: str, what: str) -> str:
    """Trim a name and check that it is usable.

    Args:
        value: Name typed by the user.
        what: What is being named, used in the error message.

    Returns:
        The trimmed name.

    Raises:
        ProjectError: With ``VALIDATION`` when the name is empty or too long.
    """
    name = value.strip()
    if not name:
        raise ProjectError(ProjectErrorCode.VALIDATION, f"the {what} name cannot be empty", {"field": "name"})
    if len(name) > MAX_NAME_LENGTH:
        raise ProjectError(
            ProjectErrorCode.VALIDATION,
            f"the {what} name is longer than {MAX_NAME_LENGTH} characters",
            {"field": "name", "max": MAX_NAME_LENGTH},
        )
    return name
