"""Rule: packages import only their own layer or lower layers (docs/design/03-architecture.md §2).

The project pipeline packages add their own rules (docs/design/13-slice1-contracts.md §9): ``common/``
and ``pipeline/`` stay pure, a block never imports another block or ``orchestration/``, and ``web/``
reaches blocks only through ``blocks/_registry.py``.
"""

import ast

import pytest

from tests.rules.source_files import PACKAGE_NAME, SOURCE_ROOT, iter_python_files, parse_file, relative

LAYERS: dict[str, int] = {
    "core": 0,
    "common": 0,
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
    "pipeline": 3,
    "blocks": 3,
    "orchestration": 3,
    "web": 4,
    "cli": 5,
}
WORKERS = "workers"
# Pure libraries workers may import: no database, no server (docs/design/07-block-execution.md).
WORKER_SHARED_LIBRARIES = frozenset({"media", "workflow"})
# Pure packages: no storage, activities, web, projects or tasks; only these project imports.
PURE_PACKAGES = frozenset({"common", "pipeline"})
PURE_ALLOWED_PACKAGES = frozenset({"common", "core"})
PURE_ALLOWED_MODULES = frozenset({f"{PACKAGE_NAME}.workflow.hashing"})
BLOCKS = "blocks"
BLOCK_REGISTRY_MODULE = f"{PACKAGE_NAME}.blocks._registry"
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


def pure_violations(owner: str, imports: list[str]) -> list[str]:
    """Find project imports a pure package may not make.

    Args:
        owner: Pure package that contains the importing module (``common`` or ``pipeline``).
        imports: Modules it imports.

    Returns:
        Descriptions of the violations.
    """
    return [
        f"pure {owner} imports {name}"
        for name in imports
        if subpackage_of(name) not in (None, owner, *PURE_ALLOWED_PACKAGES)
        and name not in PURE_ALLOWED_MODULES
    ]


def block_violations(block_id: str, imports: list[str]) -> list[str]:
    """Find imports of another block or of the orchestration package from inside a block folder.

    Args:
        block_id: Folder name of the block that contains the importing module.
        imports: Modules it imports.

    Returns:
        Descriptions of the violations.
    """
    problems: list[str] = []
    for name in imports:
        parts = name.split(".")
        target = subpackage_of(name)
        if target == "orchestration" or (target == BLOCKS and parts[2:3] != [block_id]):
            problems.append(f"block {block_id} imports {name}")
    return problems


def web_block_violations(imports: list[str]) -> list[str]:
    """Find imports of block code from the web layer that bypass the block registry.

    Args:
        imports: Modules a web module imports.

    Returns:
        Descriptions of the violations.
    """
    return [
        f"web imports {name}"
        for name in imports
        if subpackage_of(name) == BLOCKS and name != BLOCK_REGISTRY_MODULE
    ]


def test_pure_packages_import_only_pure_code() -> None:
    """``common/`` and ``pipeline/`` import no storage, activities, web, projects or tasks."""
    offenders: list[str] = []
    for package in PURE_PACKAGES:
        for path in iter_python_files(SOURCE_ROOT / package):
            offenders.extend(
                f"{relative(path)}: {problem}"
                for problem in pure_violations(package, imported_modules(parse_file(path)))
            )
    assert offenders == []


def test_blocks_stay_apart_and_web_uses_the_registry() -> None:
    """No block imports another block or orchestration; web imports blocks only through the registry."""
    offenders: list[str] = []
    for path in iter_python_files(SOURCE_ROOT / BLOCKS):
        parts = path.relative_to(SOURCE_ROOT / BLOCKS).parts
        if len(parts) > 1:
            problems = block_violations(parts[0], imported_modules(parse_file(path)))
            offenders.extend(f"{relative(path)}: {problem}" for problem in problems)
    for path in iter_python_files(SOURCE_ROOT / "web"):
        problems = web_block_violations(imported_modules(parse_file(path)))
        offenders.extend(f"{relative(path)}: {problem}" for problem in problems)
    assert offenders == []


@pytest.mark.parametrize(
    ("module", "allowed"),
    [
        (f"{PACKAGE_NAME}.pipeline.ports", True),
        (f"{PACKAGE_NAME}.common.fingerprints", True),
        (f"{PACKAGE_NAME}.core.errors", True),
        (f"{PACKAGE_NAME}.workflow.hashing", True),
        ("pydantic", True),
        (f"{PACKAGE_NAME}.workflow.graph", False),
        (f"{PACKAGE_NAME}.storage.tables", False),
        (f"{PACKAGE_NAME}.activities.runner", False),
        (f"{PACKAGE_NAME}.web.app", False),
        (f"{PACKAGE_NAME}.projects.service", False),
        (f"{PACKAGE_NAME}.tasks.service", False),
    ],
)
def test_pure_rule_allows_only_pure_imports(module: str, allowed: bool) -> None:
    """The pipeline package may import itself, common, core and workflow.hashing, nothing else."""
    assert (pure_violations("pipeline", [module]) == []) is allowed


@pytest.mark.parametrize(
    ("module", "allowed"),
    [
        (f"{PACKAGE_NAME}.blocks.predict.params", True),
        (f"{PACKAGE_NAME}.pipeline.contract", True),
        (f"{PACKAGE_NAME}.blocks.import_data.manifest", False),
        (f"{PACKAGE_NAME}.blocks._registry", False),
        (f"{PACKAGE_NAME}.orchestration.event_sink", False),
    ],
)
def test_block_rule_refuses_other_blocks_and_orchestration(module: str, allowed: bool) -> None:
    """A block imports its own folder and lower code, never a sibling block or orchestration."""
    assert (block_violations("predict", [module]) == []) is allowed


def test_web_rule_allows_only_the_registry() -> None:
    """Web may import ``blocks._registry`` but not a block folder."""
    assert web_block_violations([BLOCK_REGISTRY_MODULE]) == []
    assert web_block_violations([f"{PACKAGE_NAME}.blocks.predict.manifest"]) != []
