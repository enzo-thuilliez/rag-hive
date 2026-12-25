"""Parsed documents kept on disk, so a PDF is not parsed again on every benchmark.

A file is named after everything that can change what a parser returns: the PDF's content, the
pages, the parser and its options, RAG Hive's parsing code and every installed package. When any
of them changes, the name does too, and the document is parsed again.
"""

import asyncio
import json
import logging
import tempfile
from collections.abc import Sequence
from functools import cache
from hashlib import sha256
from importlib.metadata import distributions
from pathlib import Path
from time import perf_counter

from pydantic import Field, ValidationError

from rag_hive.core.data import DataModel
from rag_hive.core.models import ParsedDocument
from rag_hive.corpus.download import sha256_of
from rag_hive.parsers import Parser

logger = logging.getLogger("rag_hive.benchmark")

_PACKAGE = Path(__file__).parent.parent
_PARSING_CODE = ("parsers", "core")
"""Folders of RAG Hive whose code changes what a parser returns."""


class CachedParse(DataModel):
    """Content of one file."""

    seconds: float = Field(ge=0, description="How long the parser took when it really ran.")
    document: ParsedDocument


async def parse_cached(
    parser: Parser, path: Path, pages: Sequence[int] | None, folder: Path | None
) -> CachedParse:
    """Return what the parser reads in a PDF, from `folder` when it was already parsed.

    A folder that can't be read or written is logged, and the document is parsed as usual.

    Args:
        parser: The parser.
        path: The PDF.
        pages: 1-based pages to read, or None for the whole file.
        folder: Where parsed documents are kept. None: always parse.
    """
    file = await asyncio.to_thread(_file, parser, path, pages, folder) if folder else None
    if file and (found := await asyncio.to_thread(_read, file)):
        # The PDF may have moved since.
        return found.model_copy(
            update={"document": found.document.model_copy(update={"source_path": path})}
        )
    start = perf_counter()
    document = await parser.parse(path, pages)
    result = CachedParse(seconds=perf_counter() - start, document=document)
    if file:
        await asyncio.to_thread(_write, file, result)
    return result


def _file(parser: Parser, path: Path, pages: Sequence[int] | None, folder: Path) -> Path:
    """Return where this parse is kept."""
    key = [
        sha256_of(path),
        pages and list(pages),
        parser.name,
        parser.config.model_dump(mode="json"),
        _version(),
    ]
    digest = sha256(json.dumps(key, sort_keys=True).encode()).hexdigest()
    return folder / f"{parser.name}-{digest[:32]}.json"


@cache
def _version() -> str:
    """Return a digest of the parsing code and of every installed package's version.

    Parsers rely on packages that rely on others, so none is left out.
    """
    digest = sha256()
    for package in sorted(f"{item.name}=={item.version}" for item in distributions()):
        digest.update(package.encode())
    for source in sorted(item for name in _PARSING_CODE for item in (_PACKAGE / name).glob("*.py")):
        digest.update(source.name.encode() + source.read_bytes())
    return digest.hexdigest()


def _read(file: Path) -> CachedParse | None:
    """Return a kept parse, or None if there is none that can be read."""
    try:
        return CachedParse.model_validate_json(file.read_bytes())
    except FileNotFoundError:
        return None
    except (OSError, ValidationError) as error:
        logger.warning("Parsing again, %s can't be read: %s", file, error)
        return None


def _write(file: Path, result: CachedParse) -> None:
    """Keep a parse. The file is whole or not there, even with two benchmarks at once."""
    partial = None
    try:
        file.parent.mkdir(parents=True, exist_ok=True)
        with tempfile.NamedTemporaryFile(
            "w", encoding="utf-8", dir=file.parent, suffix=".tmp", delete=False
        ) as opened:
            partial = Path(opened.name)
            opened.write(result.model_dump_json())
        partial.replace(file)
    except OSError as error:
        logger.warning("The parsed document was not kept: %s", error)
        if partial:
            partial.unlink(missing_ok=True)
