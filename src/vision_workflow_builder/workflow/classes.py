"""Project class catalog (docs/design/02-workflow-engine.md §7).

The project has one catalog of classes with stable ids; each model slot selects its own class set by
id, so renaming a class in the catalog propagates to every slot without touching workflows.
"""

from collections.abc import Iterable, Iterator

from pydantic import Field

from vision_workflow_builder.workflow.errors import WorkflowError, WorkflowErrorCode
from vision_workflow_builder.workflow.ports import FrozenModel


class ProjectClass(FrozenModel):
    """One class of the project catalog.

    Attributes:
        id: Stable identifier referenced by class sets, labels and port values.
        name: Display name; may change without breaking references.
    """

    id: str = Field(min_length=1)
    name: str = Field(min_length=1)


class ClassCatalog:
    """The classes of a project, by id."""

    def __init__(self, classes: Iterable[ProjectClass] = ()) -> None:
        """Create the catalog.

        Args:
            classes: The project classes.

        Raises:
            WorkflowError: ``DUPLICATE_CLASS`` if two classes share an id or a name.
        """
        self._by_id: dict[str, ProjectClass] = {}
        names: set[str] = set()
        for item in classes:
            if item.id in self._by_id or item.name in names:
                raise WorkflowError(
                    WorkflowErrorCode.DUPLICATE_CLASS, f"class {item.id!r} ({item.name!r}) is duplicated"
                )
            self._by_id[item.id] = item
            names.add(item.name)

    def __contains__(self, class_id: object) -> bool:
        """Tell whether a class id is in the catalog.

        Args:
            class_id: Id to look up.

        Returns:
            ``True`` when the catalog has the class.
        """
        return class_id in self._by_id

    def __iter__(self) -> Iterator[ProjectClass]:
        """Iterate over the classes in insertion order.

        Yields:
            Each class.
        """
        yield from self._by_id.values()

    def __len__(self) -> int:
        """Count the classes.

        Returns:
            The number of classes.
        """
        return len(self._by_id)

    @property
    def ids(self) -> frozenset[str]:
        """Return every class id.

        Returns:
            The ids.
        """
        return frozenset(self._by_id)

    def name_of(self, class_id: str) -> str:
        """Return the display name of a class.

        Args:
            class_id: Id of the class.

        Returns:
            Its name.

        Raises:
            WorkflowError: ``UNKNOWN_CLASS`` if the id is not in the catalog.
        """
        found = self._by_id.get(class_id)
        if found is None:
            raise WorkflowError(WorkflowErrorCode.UNKNOWN_CLASS, f"class {class_id!r} is not in the catalog")
        return found.name

    def unknown(self, class_ids: Iterable[str]) -> list[str]:
        """List the ids that are not in the catalog.

        Args:
            class_ids: Ids to check.

        Returns:
            Unknown ids, sorted and without repeats.
        """
        return sorted(set(class_ids) - self.ids)
