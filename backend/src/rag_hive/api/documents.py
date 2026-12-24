"""Document endpoints: listing what can be benchmarked, and uploading a PDF."""

import asyncio
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from pydantic import Field

from rag_hive.config import Settings, get_settings
from rag_hive.core.wire import WireModel
from rag_hive.runs.documents import (
    InvalidUploadError,
    UploadTooLargeError,
    list_documents,
    save_upload,
)

router = APIRouter(prefix="/documents", tags=["documents"])


class DocumentItem(WireModel):
    """One document of `GET /api/documents`."""

    id: str = Field(description="Start a run on the document with this id.")
    title: str
    pages: int | None = Field(description="Pages a run reads. None: not known yet.")
    ready: bool = Field(description="Whether the PDF is on the backend's machine.")
    golden_questions: int = Field(ge=0, description="Reviewed questions. 0: the LLM writes them.")


class DocumentsResponse(WireModel):
    """Body of `GET /api/documents`."""

    documents: list[DocumentItem]


@router.get("")
async def get_documents(settings: Annotated[Settings, Depends(get_settings)]) -> DocumentsResponse:
    """List the corpus documents and the uploaded PDFs."""
    documents = await asyncio.to_thread(list_documents, settings)
    return DocumentsResponse(
        documents=[
            DocumentItem(
                id=document.id,
                title=document.title,
                pages=document.pages,
                ready=document.ready,
                golden_questions=document.golden_questions,
            )
            for document in documents
        ]
    )


class UploadResponse(WireModel):
    """Body of `POST /api/documents`."""

    document_id: str = Field(description="Start a run on the PDF with this id.")


@router.post(
    "",
    status_code=status.HTTP_201_CREATED,
    openapi_extra={
        "requestBody": {
            "required": True,
            "content": {"application/pdf": {"schema": {"type": "string", "format": "binary"}}},
        }
    },
)
async def upload_document(
    request: Request,
    name: Annotated[str, Query(max_length=255, description="The file's name.")],
    settings: Annotated[Settings, Depends(get_settings)],
) -> UploadResponse:
    """Store the PDF sent as the request's body.

    Raises:
        HTTPException: 413 if it is too large, 415 if it is not a PDF.
    """
    try:
        return UploadResponse(document_id=await save_upload(name, request.stream(), settings))
    except UploadTooLargeError as error:
        raise HTTPException(status.HTTP_413_CONTENT_TOO_LARGE, str(error)) from error
    except InvalidUploadError as error:
        raise HTTPException(status.HTTP_415_UNSUPPORTED_MEDIA_TYPE, str(error)) from error
