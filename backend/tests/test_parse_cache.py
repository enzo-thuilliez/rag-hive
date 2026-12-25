"""Parsed documents kept on disk: used again only when nothing that matters changed."""

from collections.abc import Sequence
from pathlib import Path
from typing import ClassVar

import pytest

from rag_hive.benchmark import parse_cache
from rag_hive.benchmark.models import PipelineConfig
from rag_hive.benchmark.parse_cache import CachedParse, parse_cached
from rag_hive.benchmark.pipeline import PipelineRunner
from rag_hive.core.models import ParsedDocument
from rag_hive.parsers import ParserConfig
from rag_hive.parsers.pypdf import PypdfParser
from tests.documents import text_at, write_pdf

pytestmark = pytest.mark.anyio


PAGES = [[text_at(20, 40, "One")], [text_at(20, 40, "Two")]]


class OptionConfig(ParserConfig):
    level: int = 1


class CountingParser(PypdfParser):
    """pypdf with an option. Records its calls."""

    config_model = OptionConfig
    calls: ClassVar[list[Path]] = []

    async def parse(self, path: Path, pages: Sequence[int] | None = None) -> ParsedDocument:
        self.calls.append(path)
        return await super().parse(path, pages)


@pytest.fixture
def pdf(tmp_path: Path) -> Path:
    CountingParser.calls.clear()
    return write_pdf(tmp_path / "a.pdf", PAGES)


@pytest.fixture
def folder(tmp_path: Path) -> Path:
    return tmp_path / "kept"


def kept_in(folder: Path) -> list[Path]:
    return list(folder.iterdir())


async def test_a_document_is_parsed_once(pdf: Path, folder: Path) -> None:
    first = await parse_cached(CountingParser(), pdf, None, folder)
    moved = write_pdf(pdf.with_name("b.pdf"), PAGES)
    second = await parse_cached(CountingParser(), moved, None, folder)

    assert CountingParser.calls == [pdf]
    assert second.seconds == first.seconds
    assert second.document.elements == first.document.elements
    assert second.document.source_path == moved
    assert len(kept_in(folder)) == 1


async def test_any_change_parses_again(
    pdf: Path, folder: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    await parse_cached(CountingParser(), pdf, None, folder)
    await parse_cached(CountingParser(), pdf, [1], folder)
    await parse_cached(CountingParser(), pdf, [2], folder)
    await parse_cached(CountingParser(OptionConfig(level=2)), pdf, None, folder)
    monkeypatch.setattr(parse_cache, "_version", lambda: "another")
    await parse_cached(CountingParser(), pdf, None, folder)
    write_pdf(pdf, [[text_at(20, 40, "Three")]])
    last = await parse_cached(CountingParser(), pdf, None, folder)

    assert len(CountingParser.calls) == 6
    assert "Three" in last.document.elements[0].text


async def test_an_unreadable_file_or_folder_does_not_stop_the_benchmark(
    pdf: Path, folder: Path
) -> None:
    await parse_cached(CountingParser(), pdf, None, folder)
    (kept,) = kept_in(folder)
    kept.write_text("{", encoding="utf-8")
    again = await parse_cached(CountingParser(), pdf, None, folder)
    anyway = await parse_cached(CountingParser(), pdf, None, pdf)

    assert len(CountingParser.calls) == 3
    assert again.document == anyway.document
    assert CachedParse.model_validate_json(kept.read_bytes()) == again


async def test_reports_show_the_time_of_the_real_parse(pdf: Path, folder: Path) -> None:
    config = PipelineConfig(id="c", parser="pypdf", chunker="fixed", retriever="bm25")
    await PipelineRunner(pdf, None, folder).run(config, [], top_k=1, min_tokens=1)
    (kept,) = kept_in(folder)
    slow = CachedParse.model_validate_json(kept.read_bytes()).model_copy(update={"seconds": 60})
    kept.write_text(slow.model_dump_json(), encoding="utf-8")

    run = await PipelineRunner(pdf, None, folder).run(config, [], top_k=1, min_tokens=1)

    assert run.parse_seconds == 60
