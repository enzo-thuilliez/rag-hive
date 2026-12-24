"""Document endpoints: uploading a PDF to benchmark."""

from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from pydantic import Field

from rag_hive.config import Settings, get_settings
from rag_hive.core.wire import WireModel
from rag_hive.runs.documents import InvalidUploadError, UploadTooLargeError, save_upload

router = APIRouter(prefix="/documents", tags=["documents"])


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
