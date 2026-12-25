"""The documents a run can use: the corpus and the PDFs uploaded from the dashboard."""

import asyncio
import hashlib
import re
from collections.abc import AsyncIterator
from dataclasses import dataclass
from pathlib import Path

from rag_hive.config import Settings
from rag_hive.corpus.download import document_path
from rag_hive.corpus.manifest import load_manifest
from rag_hive.corpus.models import CorpusEntry
from rag_hive.evaluation.golden import GoldenQuestion, load_golden_set

_PDF_HEADER = b"%PDF-"


class UnknownDocumentError(LookupError):
    """No corpus entry and no upload has that id."""


class MissingFileError(FileNotFoundError):
    """The corpus document is known, but its PDF is not on this machine."""


class InvalidUploadError(ValueError):
    """The uploaded bytes are not a PDF."""


class UploadTooLargeError(ValueError):
    """The upload exceeds `Settings.max_upload_mb`."""


@dataclass(frozen=True, slots=True)
class RunDocument:
    """A document ready to be benchmarked.

    Attributes:
        id: Corpus id or upload id.
        path: Its PDF.
        pages: 1-based pages to read, or None for all of them.
        golden_set: Its reviewed questions, empty when there are none.
    """

    id: str
    path: Path
    pages: list[int] | None
    golden_set: list[GoldenQuestion]


@dataclass(frozen=True, slots=True)
class DocumentSummary:
    """A document as offered to the person starting a run.

    Attributes:
        id: What `find_document` takes.
        title: Title from the manifest, or the id of an upload.
        pages: Number of pages a run reads, None if unknown.
        ready: Whether the PDF is on this machine.
        golden_questions: How many reviewed questions it has.
    """

    id: str
    title: str
    pages: int | None
    ready: bool
    golden_questions: int


def list_documents(settings: Settings) -> list[DocumentSummary]:
    """Return the corpus in manifest order, then the uploads by name. Blocking."""
    corpus = [_summary(entry, settings) for entry in load_manifest(settings.corpus_manifest_path)]
    uploads = [
        DocumentSummary(path.stem, path.stem, pages=None, ready=True, golden_questions=0)
        for path in sorted(settings.upload_dir.glob("*.pdf"))
    ]
    return corpus + uploads


def _summary(entry: CorpusEntry, settings: Settings) -> DocumentSummary:
    """Describe one corpus document."""
    known = entry.page_range is not None or entry.pages is not None
    return DocumentSummary(
        id=entry.id,
        title=entry.title,
        pages=len(entry.selected_pages()) if known else None,
        ready=_corpus_path(entry, settings).is_file(),
        golden_questions=len(_golden_set(entry.id, settings)),
    )


def _corpus_path(entry: CorpusEntry, settings: Settings) -> Path:
    """Return where `make corpus` puts a document."""
    derived = entry.derivation is not None
    folder = settings.corpus_derived_dir if derived else settings.corpus_raw_dir
    return document_path(entry, folder)


def _golden_set(document_id: str, settings: Settings) -> list[GoldenQuestion]:
    """Return a corpus document's reviewed questions, or an empty list."""
    path = settings.golden_dir / f"{document_id}.yaml"
    return load_golden_set(path) if path.is_file() else []


def find_document(document_id: str, settings: Settings) -> RunDocument:
    """Return the corpus document or the upload with that id. Blocking.

    Raises:
        UnknownDocumentError: If there is none.
        MissingFileError: If its PDF has not been downloaded.
    """
    entries = {entry.id: entry for entry in load_manifest(settings.corpus_manifest_path)}
    entry = entries.get(document_id)
    if entry is None:
        # Compared with the files present, never joined to a path: the id comes from a request.
        uploads = {path.stem: path for path in settings.upload_dir.glob("*.pdf")}
        if document_id not in uploads:
            msg = f"unknown document {document_id!r}"
            raise UnknownDocumentError(msg)
        return RunDocument(document_id, uploads[document_id], pages=None, golden_set=[])
    path = _corpus_path(entry, settings)
    if not path.is_file():
        msg = f"the PDF of {document_id!r} is not on this machine: run `make corpus`"
        raise MissingFileError(msg)
    return RunDocument(
        document_id,
        path,
        pages=entry.selected_pages() if entry.page_range else None,
        golden_set=_golden_set(document_id, settings),
    )


async def save_upload(name: str, body: AsyncIterator[bytes], settings: Settings) -> str:
    """Store an uploaded PDF and return its document id.

    The id is made of the file name and the content's checksum, so uploading the same file twice
    keeps one copy.

    Args:
        name: File name given by the browser, used only to make the id readable.
        body: The file's bytes.
        settings: Where to store it and how large it can be.

    Raises:
        InvalidUploadError: If the content is not a PDF.
        UploadTooLargeError: If it is larger than `Settings.max_upload_mb`.
    """
    content = bytearray()
    async for part in body:
        content += part
        if len(content) > settings.max_upload_mb * 1024 * 1024:
            msg = f"the file is larger than {settings.max_upload_mb} MB"
            raise UploadTooLargeError(msg)
        if len(content) >= len(_PDF_HEADER) and not content.startswith(_PDF_HEADER):
            break
    if not content.startswith(_PDF_HEADER):
        msg = "the file is not a PDF"
        raise InvalidUploadError(msg)
    stem = name.rsplit("/", 1)[-1].removesuffix(".pdf").lower()
    slug = re.sub(r"[^a-z0-9]+", "-", stem).strip("-")[:60].strip("-") or "document"
    document_id = f"{slug}-{hashlib.sha256(content).hexdigest()[:8]}"
    await asyncio.to_thread(_write, settings.upload_dir / f"{document_id}.pdf", bytes(content))
    return document_id


def _write(path: Path, content: bytes) -> None:
    """Write a file, creating its folder."""
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(content)
