"""The grid of configs to benchmark, built from the registries."""

from collections.abc import Sequence
from itertools import product

from rag_hive.benchmark.models import PipelineConfig
from rag_hive.chunkers import chunker_registry
from rag_hive.embedders import embedder_registry
from rag_hive.parsers import parser_registry
from rag_hive.rerankers import reranker_registry
from rag_hive.retrievers import retriever_registry


def build_grid(
    parsers: Sequence[str] | None = None,
    chunkers: Sequence[str] | None = None,
    embedders: Sequence[str] | None = None,
    retrievers: Sequence[str] | None = None,
    rerankers: Sequence[str | None] = (None,),
) -> list[PipelineConfig]:
    """Return every combination of the given components, with their default options.

    A retriever that doesn't use embeddings appears once per parser and chunker, without an
    embedder.

    Args:
        parsers: Registered names, or None for all of them. The same goes for the others.
        chunkers: Chunker names.
        embedders: Embedder names.
        retrievers: Retriever names.
        rerankers: Reranker names, and None for the pipelines without one. Without any by
            default, since each one multiplies the grid.

    Raises:
        UnknownComponentError: If a name isn't registered.
    """
    chosen_parsers = [parser_registry.get(name).name for name in parsers or parser_registry.names()]
    chosen_chunkers = [
        chunker_registry.get(name).name for name in chunkers or chunker_registry.names()
    ]
    chosen_embedders = [
        embedder_registry.get(name).name for name in embedders or embedder_registry.names()
    ]
    searches: list[tuple[str | None, str]] = []
    for name in retrievers or retriever_registry.names():
        if retriever_registry.get(name).uses_embeddings:
            searches += [(embedder, name) for embedder in chosen_embedders]
        else:
            searches.append((None, name))
    chosen_rerankers = [name and reranker_registry.get(name).name for name in rerankers]
    combinations = product(chosen_parsers, chosen_chunkers, searches, chosen_rerankers)
    return [
        PipelineConfig(
            id=f"cfg-{number}",
            parser=parser,
            chunker=chunker,
            embedder=embedder,
            retriever=retriever,
            reranker=reranker,
        )
        for number, (parser, chunker, (embedder, retriever), reranker) in enumerate(
            combinations, start=1
        )
    ]
