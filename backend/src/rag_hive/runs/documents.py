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
    folder = settings.corpus_raw_dir if entry.derivation is None else settings.corpus_derived_dir
    path = document_path(entry, folder)
    if not path.is_file():
        msg = f"the PDF of {document_id!r} is not on this machine: run `make corpus`"
        raise MissingFileError(msg)
    golden_path = settings.golden_dir / f"{document_id}.yaml"
    return RunDocument(
        document_id,
        path,
        pages=entry.selected_pages() if entry.page_range else None,
        golden_set=load_golden_set(golden_path) if golden_path.is_file() else [],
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
