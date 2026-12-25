"""A person's decisions on draft questions: accept, reject, or leave for later.

The file that holds a question says what was decided, so nothing else needs to be stored:
`<golden_dir>/drafts/` for the undecided ones, `<golden_dir>/` for the accepted ones (what runs and
benchmarks use) and `<golden_dir>/rejected/` for the others. A question is never deleted, so every
decision can be undone.
"""

import os
import tempfile
from collections.abc import Sequence
from pathlib import Path
from threading import Lock
from typing import Literal

import yaml

from rag_hive.evaluation.golden import GoldenQuestion, load_golden_set

type Decision = Literal["undecided", "accepted", "rejected"]
"""What a person decided about a question."""

_FOLDERS: dict[Decision, str] = {"accepted": "", "rejected": "rejected", "undecided": "drafts"}
"""Folder of each decision in `Settings.golden_dir`. A decided question wins over its draft."""

_HEADERS: dict[Decision, str] = {
    "accepted": "# Reviewed by a person. See data/golden/README.md.\n",
    "rejected": "# Rejected by a person, not used. See data/golden/README.md.\n",
    "undecided": "# DRAFT: not reviewed by a person. See data/golden/README.md.\n",
}

_files = Lock()
"""One change at a time: each reads, then rewrites, whole files."""


class UnknownDraftError(LookupError):
    """The document has no such question."""


def load_decisions(golden_dir: Path, document_id: str) -> list[tuple[GoldenQuestion, Decision]]:
    """Return a document's questions with what was decided, undecided ones first. Blocking.

    Args:
        golden_dir: `Settings.golden_dir`.
        document_id: Id of a document of the corpus manifest. It becomes a file name, so it must
            have been checked.

    Raises:
        ValueError: If a file is not a valid golden set.
    """
    found: dict[str, tuple[GoldenQuestion, Decision]] = {}
    for decision in _FOLDERS:
        for question in _load(golden_dir, decision, document_id):
            found.setdefault(question.id, (question, decision))
    return sorted(found.values(), key=lambda item: item[1] != "undecided")


def decide(golden_dir: Path, question: GoldenQuestion, decision: Decision) -> None:
    """Save a question, as edited, in the file of its decision. Blocking.

    It is written there before it is removed from the others, and each file is replaced in one
    step: an interruption can leave a question in two files, but not lose it or cut a file short.
    Comments are kept only at the top of a file.

    Args:
        golden_dir: `Settings.golden_dir`.
        question: The question. Its `document_id` must have been checked, as in `load_decisions`.
        decision: What was decided.

    Raises:
        UnknownDraftError: If the document has no question with that id.
        ValueError: If a file is not a valid golden set.
    """
    document_id = question.document_id
    with _files:
        files = {name: _load(golden_dir, name, document_id) for name in _FOLDERS}
        if not any(item.id == question.id for items in files.values() for item in items):
            msg = f"{document_id!r} has no question {question.id!r}"
            raise UnknownDraftError(msg)
        kept = files.pop(decision)
        if any(item.id == question.id for item in kept):
            kept = [question if item.id == question.id else item for item in kept]
        elif decision == "undecided":
            # An undone decision is the next one to take again.
            kept = [question, *kept]
        else:
            kept = [*kept, question]
        _save(golden_dir, decision, document_id, kept)
        for name, items in files.items():
            others = [item for item in items if item.id != question.id]
            if len(others) < len(items):
                _save(golden_dir, name, document_id, others)


def _path(golden_dir: Path, decision: Decision, document_id: str) -> Path:
    """Return the file of a document's questions with that decision."""
    return golden_dir / _FOLDERS[decision] / f"{document_id}.yaml"


def _load(golden_dir: Path, decision: Decision, document_id: str) -> list[GoldenQuestion]:
    """Return the questions of one file, none if there is no file."""
    path = _path(golden_dir, decision, document_id)
    return load_golden_set(path) if path.is_file() else []


def _save(
    golden_dir: Path, decision: Decision, document_id: str, questions: Sequence[GoldenQuestion]
) -> None:
    """Replace one file in one step. It goes away with its last question."""
    path = _path(golden_dir, decision, document_id)
    if not questions:
        path.unlink()
        return
    header = _header(path) or _HEADERS[decision]
    body = yaml.safe_dump(
        [question.model_dump(mode="json") for question in questions],
        sort_keys=False,
        allow_unicode=True,
        width=96,
    )
    path.parent.mkdir(parents=True, exist_ok=True)
    descriptor, name = tempfile.mkstemp(dir=path.parent, prefix=".", suffix=".tmp")
    temporary = Path(name)
    try:
        with os.fdopen(descriptor, "w", encoding="utf-8") as file:
            file.write(header + body)
        temporary.chmod(0o644)
        temporary.replace(path)
    finally:
        temporary.unlink(missing_ok=True)


def _header(path: Path) -> str:
    """Return the comment lines at the top of a file."""
    if not path.is_file():
        return ""
    lines = path.read_text(encoding="utf-8").splitlines(keepends=True)
    end = next((at for at, line in enumerate(lines) if not line.startswith("#")), len(lines))
    return "".join(lines[:end])
