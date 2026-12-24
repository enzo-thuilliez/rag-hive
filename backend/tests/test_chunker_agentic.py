import asyncio

import pytest
from pydantic import BaseModel

from rag_hive.chunkers import agentic, chunker_registry
from rag_hive.core.models import Chunk
from tests.documents import document, element
from tests.fakes import FakeLLM


class Answer(BaseModel):
    new_subjects: list[int]


STORY = "Bee one. Bee two. Tax one. Tax two. Sea one. Sea two."


def split(
    monkeypatch: pytest.MonkeyPatch, *answers: list[int], text: str = STORY, **options: int
) -> tuple[list[str], FakeLLM]:
    llm = FakeLLM(*(Answer(new_subjects=answer) for answer in answers))
    monkeypatch.setattr(agentic, "create_llm", lambda _settings: llm)
    chunker = chunker_registry.create("agentic", {"overlap": 0, **options})
    source = document(element(text)) if text else document()
    chunks = asyncio.run(chunker.chunk(source))
    assert not llm.replies
    return [chunk.text for chunk in chunks], llm


def test_cuts_where_the_llm_says(monkeypatch: pytest.MonkeyPatch) -> None:
    chunks, llm = split(monkeypatch, [3, 5])

    assert chunks == ["Bee one. Bee two.", "Tax one. Tax two.", "Sea one. Sea two."]
    assert "\n1: Bee one.\n2: Bee two.\n3: Tax one." in llm.prompts[0]


def test_invented_and_repeated_numbers_are_ignored(monkeypatch: pytest.MonkeyPatch) -> None:
    chunks, _ = split(monkeypatch, [99, 5, 5, 1, 0, -3])

    assert chunks == ["Bee one. Bee two. Tax one. Tax two.", "Sea one. Sea two."]


def test_the_next_reading_starts_at_the_last_subject(monkeypatch: pytest.MonkeyPatch) -> None:
    chunks, llm = split(monkeypatch, [3], [3], read_size=8)

    assert chunks == ["Bee one. Bee two.", "Tax one. Tax two.", "Sea one. Sea two."]
    assert llm.prompts[1].endswith("\n1: Tax one.\n2: Tax two.\n3: Sea one.\n4: Sea two.")


def test_a_reading_without_a_new_subject_moves_on(monkeypatch: pytest.MonkeyPatch) -> None:
    chunks, llm = split(monkeypatch, [], [], [], read_size=4)

    assert chunks == [STORY]
    assert llm.prompts[2].endswith("\n1: Sea one.\n2: Sea two.")


def test_long_passages_are_split_with_an_overlap(monkeypatch: pytest.MonkeyPatch) -> None:
    chunks, _ = split(monkeypatch, [5], size=6, overlap=2)

    assert chunks == ["Bee one. Bee two. Tax one.", "Tax one. Tax two.", "Sea one. Sea two."]


def test_an_empty_document_needs_no_llm(monkeypatch: pytest.MonkeyPatch) -> None:
    assert split(monkeypatch, text="")[0] == []


def test_provenance_follows_the_elements(monkeypatch: pytest.MonkeyPatch) -> None:
    source = document(element("Bee one. Tax one."), element("Tax two.", page=2, kind="list"))

    def chunk() -> list[Chunk]:
        llm = FakeLLM(Answer(new_subjects=[2]))
        monkeypatch.setattr(agentic, "create_llm", lambda _settings: llm)
        return asyncio.run(chunker_registry.create("agentic").chunk(source))

    chunks = chunk()
    assert [(item.id, item.page, item.last_page, item.element_type) for item in chunks] == [
        ("c1", 1, 1, "text"),
        ("c2", 1, 2, "text"),
    ]
    assert chunks == chunk()
