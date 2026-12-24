"""Rule: packages import only their own layer or lower layers (docs/design/03-architecture.md §2)."""

import ast

from tests.rules.source_files import PACKAGE_NAME, SOURCE_ROOT, iter_python_files, parse_file, relative

LAYERS: dict[str, int] = {
    "core": 0,
    "storage": 1,
    "activities": 2,
    "projects": 3,
    "tasks": 3,
    "media": 3,
    "labels": 3,
    "workflow": 3,
    "curation": 3,
    "datasets": 3,
    "training": 3,
    "models": 3,
    "exchange": 3,
    "web": 4,
    "cli": 5,
}
WORKERS = "workers"
# Pure libraries workers may import: no database, no server (docs/design/07-block-execution.md).
WORKER_SHARED_LIBRARIES = frozenset({"media", "workflow"})
TOP_LEVEL_MODULES = frozenset({"__init__", "__main__"})
HEAVY_ML_MODULES = frozenset(
    {"torch", "torchvision", "ultralytics", "transformers", "timm", "onnxruntime", "cv2"}
)


def imported_modules(tree: ast.Module) -> list[str]:
    """List the absolute module names a module imports.

    Args:
        tree: Parsed module.

    Returns:
        Imported module names.
    """
    names: list[str] = []
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            names.extend(alias.name for alias in node.names)
        elif isinstance(node, ast.ImportFrom) and node.module and node.level == 0:
            names.append(node.module)
    return names


def subpackage_of(module_name: str) -> str | None:
    """Return the first-level subpackage of a project module name.

    Args:
        module_name: Dotted module name.

    Returns:
        The subpackage name, or ``None`` for modules outside the project.
    """
    parts = module_name.split(".")
    if parts[0] != PACKAGE_NAME or len(parts) < 2:
        return None
    return parts[1]


def layer_violations(owner: str, imports: list[str]) -> list[str]:
    """Find imports that break the layer order or the worker isolation.

    Args:
        owner: Subpackage that contains the importing module.
        imports: Modules it imports.

    Returns:
        Descriptions of the violations.
    """
    problems: list[str] = []
    for name in imports:
        target = subpackage_of(name)
        if owner == WORKERS and target not in (None, WORKERS, *WORKER_SHARED_LIBRARIES):
            problems.append(f"workers import {name}")
        elif owner != WORKERS and name.split(".")[0] in HEAVY_ML_MODULES:
            problems.append(f"server code imports {name}")
        elif target in LAYERS and owner in LAYERS and LAYERS[target] > LAYERS[owner]:
            problems.append(f"{owner} (layer {LAYERS[owner]}) imports {name} (layer {LAYERS[target]})")
    return problems


def test_imports_follow_layers() -> None:
    """No module imports a higher layer, workers stay isolated, the server never imports torch."""
    offenders: list[str] = []
    for path in iter_python_files(SOURCE_ROOT):
        parts = path.relative_to(SOURCE_ROOT).parts
        owner = parts[0] if len(parts) > 1 else path.stem
        if owner in TOP_LEVEL_MODULES:
            continue
        offenders.extend(
            f"{relative(path)}: {problem}"
            for problem in layer_violations(owner, imported_modules(parse_file(path)))
        )
    assert offenders == []


def test_every_subpackage_has_a_layer() -> None:
    """Each subpackage is declared in the layer table (or is the workers package)."""
    subpackages = {
        path.name for path in SOURCE_ROOT.iterdir() if path.is_dir() and path.name != "__pycache__"
    }
    undeclared = sorted(subpackages - set(LAYERS) - {WORKERS, "locales"})
    assert undeclared == []


def test_workers_may_import_only_workers() -> None:
    """Workers may share helpers inside ``workers/`` but import no other project code."""
    assert layer_violations(WORKERS, [f"{PACKAGE_NAME}.workers.emit"]) == []
    assert layer_violations(WORKERS, [f"{PACKAGE_NAME}.core.paths"]) != []
    assert layer_violations(WORKERS, [f"{PACKAGE_NAME}.storage.blobs"]) != []


def test_worker_shared_libraries_stay_pure() -> None:
    """Libraries that workers may import never import project code outside themselves."""
    offenders: list[str] = []
    for library in WORKER_SHARED_LIBRARIES:
        for path in iter_python_files(SOURCE_ROOT / library):
            offenders.extend(
                f"{relative(path)}: imports {name}"
                for name in imported_modules(parse_file(path))
                if subpackage_of(name) not in (None, library)
            )
    assert offenders == []
    assert layer_violations(WORKERS, [f"{PACKAGE_NAME}.media.frames"]) == []
    assert layer_violations(WORKERS, [f"{PACKAGE_NAME}.workflow.executor"]) == []


def test_upward_import_is_reported() -> None:
    """Importing web from core is a violation."""
    assert layer_violations("core", [f"{PACKAGE_NAME}.web.app"]) != []
