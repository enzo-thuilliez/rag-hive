"""The grid of configs to benchmark, built from the registries."""

from collections.abc import Sequence
from itertools import product

from rag_hive.benchmark.available import AvailableComponents, available_components
from rag_hive.benchmark.models import PipelineConfig
from rag_hive.chunkers import chunker_registry
from rag_hive.chunkers.page import PageChunker
from rag_hive.embedders import embedder_registry
from rag_hive.parsers import parser_registry
from rag_hive.rerankers import reranker_registry
from rag_hive.retrievers import retriever_registry


def build_grid(  # noqa: PLR0913 -- one argument per kind of component
    parsers: Sequence[str] | None = None,
    chunkers: Sequence[str] | None = None,
    embedders: Sequence[str] | None = None,
    retrievers: Sequence[str] | None = None,
    rerankers: Sequence[str | None] = (None,),
    *,
    available: AvailableComponents | None = None,
) -> list[PipelineConfig]:
    """Return every combination of the given components, with their default options.

    A retriever that doesn't use embeddings appears once per parser and chunker, without an
    embedder. One that reads page images appears once per parser, with the `page` chunker,
    whatever the chunkers chosen.

    Args:
        parsers: Registered names, or None for all those that can run here. The same goes for
            the others.
        chunkers: Chunker names.
        embedders: Embedder names.
        retrievers: Retriever names.
        rerankers: Reranker names, and None for the pipelines without one. Without any by
            default, since each one multiplies the grid.
        available: What can run here, if already checked.

    Raises:
        UnknownComponentError: If a name isn't registered.
    """
    if not (parsers and chunkers and embedders and retrievers):
        usable = available or available_components()
        # Someone who asks for a retriever should see what its embedder needs, not lose it.
        embedders = embedders or (embedder_registry.names() if retrievers else usable.embedders)
        parsers = parsers or usable.parsers
        chunkers = chunkers or usable.chunkers
        retrievers = retrievers or usable.retrievers
    chosen_parsers = [parser_registry.get(name).name for name in parsers]
    chosen_chunkers = [chunker_registry.get(name).name for name in chunkers]
    chosen_embedders = [embedder_registry.get(name).name for name in embedders]
    searches: list[tuple[str | None, str]] = []
    image_searches: list[tuple[str, tuple[str | None, str]]] = []
    for name in retrievers:
        if retriever_registry.get(name).uses_page_images:
            image_searches.append((PageChunker.name, (None, name)))
        elif retriever_registry.get(name).uses_embeddings:
            searches += [(embedder, name) for embedder in chosen_embedders]
        else:
            searches.append((None, name))
    chosen_rerankers = [name and reranker_registry.get(name).name for name in rerankers]
    pairs = [*product(chosen_chunkers, searches), *image_searches]
    combinations = product(chosen_parsers, pairs, chosen_rerankers)
    return [
        PipelineConfig(
            id=f"cfg-{number}",
            parser=parser,
            chunker=chunker,
            embedder=embedder,
            retriever=retriever,
            reranker=reranker,
        )
        for number, (parser, (chunker, (embedder, retriever)), reranker) in enumerate(
            combinations, start=1
        )
    ]
