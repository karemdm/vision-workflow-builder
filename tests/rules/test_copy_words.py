"""Rule: copy tables and locale files never use the retired words of docs/design/12-ui-conventions.md.

Checked: the ``Copy (en / pt)`` tables of the screen specs, the frontend ``en`` and ``pt`` locale files, and
every file under ``docs/design`` for a persona given to whoever decides.
"""

import json
import re
from collections.abc import Iterator
from pathlib import Path

import pytest

from tests.rules.source_files import REPO_ROOT

DESIGN_ROOT = REPO_ROOT / "docs" / "design"
LOCALES_ROOT = REPO_ROOT / "frontend" / "src" / "i18n" / "locales"
COPY_HEADING = re.compile(r"^##\s+(?:\d+\.\s+)?Copy \(en / pt\)", re.IGNORECASE)

# Doc 12 section 1: a canvas node is a "block"/"bloco"; split stays English in pt; no "Excluir" for removal.
RETIRED_WORDS: dict[str, re.Pattern[str]] = {
    "en": re.compile(r"\bstages?\b", re.IGNORECASE),
    "pt": re.compile(r"\betapas?\b|\best[aá]gios?\b|\bexclu\w*|\bdivis[aã]o\b|\bdivis[õo]es\b", re.I),
}
PERSONA = re.compile(r"project[ -]lead|l[ií]der do projeto", re.IGNORECASE)

# (locale, dotted key) -> reason; each entry must stay short and justified.
ALLOWED_LOCALE_KEYS: dict[tuple[str, str], str] = {
    ("en", "data.jobs.columns.stage"): "doc 12 1.1: 'job stage' is the stage of a job, not a canvas block",
    ("en", "data.jobs.filters.stage"): "doc 12 1.1: 'job stage' is the stage of a job, not a canvas block",
}
# (spec file name, key cell) -> reason, e.g. a retired term quoted in a 'never' row. Empty today.
ALLOWED_COPY_ROWS: dict[tuple[str, str], str] = {}


def iter_copy_rows(path: Path) -> Iterator[tuple[int, str, dict[str, str]]]:
    """Yield the rows of the copy tables of one screen spec.

    Args:
        path: Markdown file to read.

    Yields:
        ``(line number, key cell, {"en": text, "pt": text})`` for each table row under a copy heading.
    """
    in_copy = False
    columns: dict[str, int] = {}
    for number, line in enumerate(path.read_text(encoding="utf-8").splitlines(), start=1):
        if line.startswith("## "):
            in_copy = bool(COPY_HEADING.match(line))
            columns = {}
        if not in_copy or not line.startswith("|"):
            continue
        cells = [cell.strip() for cell in line.strip().strip("|").split("|")]
        header = [cell.lower() for cell in cells]
        if "en" in header and "pt" in header:
            columns = {"en": header.index("en"), "pt": header.index("pt")}
        elif columns and max(columns.values()) < len(cells):
            yield number, cells[0], {lang: cells[index] for lang, index in columns.items()}


def iter_locale_strings(node: object, prefix: str = "") -> Iterator[tuple[str, str]]:
    """Yield every string leaf of a locale tree with its dotted key.

    Args:
        node: Parsed JSON value.
        prefix: Dotted key of ``node``.

    Yields:
        ``(dotted key, text)`` pairs.
    """
    if isinstance(node, dict):
        for key, value in node.items():
            yield from iter_locale_strings(value, f"{prefix}{key}.")
    elif isinstance(node, str):
        yield prefix.rstrip("."), node


def find_copy_violations(path: Path) -> list[str]:
    """List the retired words found in the copy tables of one spec.

    Args:
        path: Screen spec to scan.

    Returns:
        One ``file:line key word`` text per violation.
    """
    found: list[str] = []
    for number, key, texts in iter_copy_rows(path):
        for lang, text in texts.items():
            match = RETIRED_WORDS[lang].search(text)
            if match and (path.name, key) not in ALLOWED_COPY_ROWS:
                found.append(f"{path.name}:{number} {key} [{lang}] {match.group(0)}")
    return found


def find_locale_violations(lang: str, data: object) -> list[str]:
    """List the retired words found in one locale tree.

    Args:
        lang: ``en`` or ``pt``.
        data: Parsed locale JSON.

    Returns:
        One ``lang key word`` text per violation.
    """
    found: list[str] = []
    for key, text in iter_locale_strings(data):
        match = RETIRED_WORDS[lang].search(text)
        if match and (lang, key) not in ALLOWED_LOCALE_KEYS:
            found.append(f"{lang} {key} {match.group(0)}")
    return found


SPECS = sorted((DESIGN_ROOT / "screens").glob("*.md"))
DESIGN_DOCS = sorted(DESIGN_ROOT.rglob("*.md"))


def test_the_gate_finds_planted_words(tmp_path: Path) -> None:
    """A planted retired word fails each scan; a clean row and an allowed key pass."""
    spec = tmp_path / "spec.md"
    spec.write_text(
        "## 3. Copy (en / pt)\n\n| Key | en | pt |\n|---|---|---|\n"
        "| `a` | Next stage | Próxima etapa |\n| `b` | Delete | Excluir |\n"
        "| `c` | Next block | Próximo bloco |\n",
        encoding="utf-8",
    )
    found = find_copy_violations(spec)
    assert [item.split()[1] for item in found] == ["`a`", "`a`", "`b`"]
    assert find_locale_violations("pt", {"x": {"y": "Divisão do estágio"}}) == ["pt x.y Divisão"]
    assert find_locale_violations("en", {"data": {"jobs": {"columns": {"stage": "Stage"}}}}) == []
    assert find_locale_violations("en", {"nav": "Project stages"}) == ["en nav stages"]
    assert PERSONA.search("the Project Lead decides") and PERSONA.search("o líder do projeto")


@pytest.mark.parametrize("spec", SPECS, ids=lambda path: path.name)
def test_copy_tables_use_no_retired_word(spec: Path) -> None:
    """The copy tables of each screen spec avoid the retired words of doc 12."""
    assert find_copy_violations(spec) == []


@pytest.mark.parametrize("lang", ["en", "pt"])
def test_locale_files_use_no_retired_word(lang: str) -> None:
    """The frontend locale files avoid the retired words of doc 12."""
    data = json.loads((LOCALES_ROOT / f"{lang}.json").read_text(encoding="utf-8"))
    assert find_locale_violations(lang, data) == []


@pytest.mark.parametrize("doc", DESIGN_DOCS, ids=lambda path: str(path.relative_to(DESIGN_ROOT)))
def test_design_docs_give_no_persona_to_the_decider(doc: Path) -> None:
    """Design docs write decisions impersonally, with no persona for whoever decides."""
    hits = [
        f"{number}: {line.strip()}"
        for number, line in enumerate(doc.read_text(encoding="utf-8").splitlines(), start=1)
        if PERSONA.search(line)
    ]
    assert hits == []
