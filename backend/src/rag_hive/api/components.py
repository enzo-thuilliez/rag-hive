"""The components a run can compare, for the grid of the dashboard."""

import asyncio

from fastapi import APIRouter
from pydantic import Field

from rag_hive.benchmark.available import available_components
from rag_hive.chunkers import chunker_registry
from rag_hive.chunkers.page import PageChunker
from rag_hive.config import get_settings
from rag_hive.core.component import summary
from rag_hive.core.wire import WireModel
from rag_hive.embedders import embedder_registry
from rag_hive.parsers import parser_registry
from rag_hive.rerankers import reranker_registry
from rag_hive.retrievers import retriever_registry

router = APIRouter(prefix="/components", tags=["components"])


class ComponentItem(WireModel):
    """One registered component."""

    name: str
    summary: str
    missing: str | None = Field(description="Why it can't run here, None if it can.")


class RetrieverItem(ComponentItem):
    """One registered retriever, and what it combines with."""

    uses_embeddings: bool
    only_with: str | None = Field(description="The one chunker it runs with, None for any.")


class ComponentsResponse(WireModel):
    """Body of `GET /api/components`."""

    parsers: list[ComponentItem]
    chunkers: list[ComponentItem]
    embedders: list[ComponentItem] = Field(description="Only the one set in `Settings`.")
    retrievers: list[RetrieverItem]
    rerankers: list[ComponentItem] = Field(description="Off unless a run asks for them.")


@router.get("")
async def list_components() -> ComponentsResponse:
    """List the registered components, and why some of them can't run here."""
    available = await asyncio.to_thread(available_components)
    missing = {(item.kind, item.name): item.reason for item in available.left_out}
    embedder = get_settings().embedding_provider
    return ComponentsResponse(
        parsers=[
            ComponentItem(
                name=name,
                summary=summary(parser_registry.get(name)),
                missing=missing.get(("parser", name)),
            )
            for name in parser_registry.names()
        ],
        chunkers=[
            ComponentItem(
                name=name,
                summary=summary(chunker_registry.get(name)),
                missing=missing.get(("chunker", name)),
            )
            for name in chunker_registry.names()
        ],
        embedders=[
            ComponentItem(
                name=embedder,
                summary=summary(embedder_registry.get(embedder)),
                missing=missing.get(("embedder", embedder)),
            )
        ],
        retrievers=[
            RetrieverItem(
                name=name,
                summary=summary(retriever),
                missing=missing.get(("retriever", name)),
                uses_embeddings=retriever.uses_embeddings,
                only_with=PageChunker.name if retriever.uses_page_images else None,
            )
            for name, retriever in (
                (name, retriever_registry.get(name)) for name in retriever_registry.names()
            )
        ],
        rerankers=[
            ComponentItem(name=name, summary=summary(reranker), missing=reranker.missing())
            for name, reranker in (
                (name, reranker_registry.get(name)) for name in reranker_registry.names()
            )
        ],
    )
