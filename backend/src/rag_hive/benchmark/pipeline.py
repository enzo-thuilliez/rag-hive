"""Runs a pipeline config on a document: parse, chunk, embed, index, search, then rerank."""

import asyncio
import json
from collections.abc import Awaitable, Callable, Collection, Mapping, Sequence
from dataclasses import dataclass
from pathlib import Path
from time import perf_counter
from typing import cast

from pydantic import JsonValue

from rag_hive.benchmark.models import PipelineConfig, PipelineRun, QuestionRetrieval
from rag_hive.benchmark.parse_cache import parse_cached
from rag_hive.chunkers import chunker_registry
from rag_hive.core.models import Chunk, ParsedDocument, ScoredChunk
from rag_hive.core.pages import render_page
from rag_hive.embedders import embedder_registry
from rag_hive.evaluation.golden import GoldenQuestion
from rag_hive.evaluation.span_matching import normalize_text
from rag_hive.parsers import parser_registry
from rag_hive.rerankers import Reranker, reranker_registry
from rag_hive.retrievers import Retriever, retriever_registry


@dataclass(frozen=True, slots=True)
class _Timed[T]:
    """A stage's output and the time it took."""

    value: T
    seconds: float


def _ignore(_message: str, _fraction: float) -> None:
    """Tell nobody about the progress."""


class PipelineRunner:
    """Runs configs on one document and keeps each stage's output for the next configs.

    A PDF is parsed once per parser, chunked once per parser and chunker, and embedded once per
    chunker and embedder, options included. Configs may run at the same time: they wait for a
    shared stage instead of repeating it. A stage that failed fails for every config that needs
    it.
    """

    def __init__(
        self,
        pdf_path: Path,
        pages: Sequence[int] | None = None,
        parsed_dir: Path | None = None,
    ) -> None:
        """Prepare to run configs on a PDF.

        Args:
            pdf_path: The document.
            pages: 1-based pages to read, or None for the whole file.
            parsed_dir: Folder of the documents already parsed. None: always parse.
        """
        self._pdf_path = pdf_path
        self._pages = pages
        self._parsed_dir = parsed_dir
        self._stages: dict[str, asyncio.Task[object]] = {}

    async def run(
        self,
        config: PipelineConfig,
        questions: Sequence[GoldenQuestion],
        *,
        top_k: int,
        min_tokens: int,
        on_progress: Callable[[str, float], None] | None = None,
    ) -> PipelineRun:
        """Run one config and retrieve chunks for every question.

        Args:
            config: The pipeline.
            questions: What to search for.
            top_k: Fewest chunks to retrieve per question.
            min_tokens: Fewest normalized tokens to retrieve per question. Fewer chunks or tokens
                come back only when the document has no more.
            on_progress: Called before each stage with what starts and the share already done,
                from 0 to 1. The shares are rough: how long a stage takes depends on the
                components.

        Raises:
            ValueError: If the retriever needs an embedder and the config has none.
        """
        retriever = retriever_registry.create(config.retriever, config.retriever_options)
        if retriever.uses_embeddings and config.embedder is None:
            msg = f"{config.id}: the {config.retriever} retriever needs an embedder"
            raise ValueError(msg)
        reranker = (
            reranker_registry.create(config.reranker, config.reranker_options)
            if config.reranker
            else None
        )
        tell = on_progress or _ignore
        drawing = 0.0
        tell("Parsing", 0.05)
        document = await self._parse(config)
        tell("Chunking", 0.4)
        chunks = await self._chunk(config)
        if retriever.uses_embeddings:
            tell("Embedding", 0.45)
        vectors = await self._embed(config) if retriever.uses_embeddings else None
        if retriever.uses_page_images:
            tell("Drawing the pages", 0.45)
            images = await self._draw({chunk.page for chunk in chunks.value})
            retriever.set_page_images(images.value)
            drawing = images.seconds
        tell("Indexing", 0.7)
        start = perf_counter()
        await retriever.index(chunks.value, vectors.value if vectors else None)
        indexing = perf_counter() - start
        tell("Searching", 0.8)
        return PipelineRun(
            retrievals=[
                await self._retrieve(config, retriever, reranker, question, top_k, min_tokens)
                for question in questions
            ],
            chunk_count=len(chunks.value),
            parse_seconds=document.seconds,
            index_seconds=chunks.seconds + (vectors.seconds if vectors else 0) + drawing + indexing,
        )

    async def parsed(self, config: PipelineConfig) -> ParsedDocument:
        """Return the document as the config's parser reads it."""
        return (await self._parse(config)).value

    def cancel(self) -> None:
        """Stop the stages still going on. What runs in a thread ends on its own, unused."""
        for stage in self._stages.values():
            stage.cancel()

    async def _retrieve(  # noqa: PLR0913, PLR0917 -- private, called once
        self,
        config: PipelineConfig,
        retriever: Retriever,
        reranker: Reranker | None,
        question: GoldenQuestion,
        top_k: int,
        min_tokens: int,
    ) -> QuestionRetrieval:
        """Search until the hits hold `min_tokens`, asking for twice as many each time.

        Only the first `rerank_candidates` are reranked. The others follow, as retrieved.
        """
        vector = await self._embed_query(config, question) if retriever.uses_embeddings else None
        candidates = config.rerank_candidates if reranker else 0
        k = max(top_k, candidates)
        while True:
            start = perf_counter()
            hits = await retriever.search(question.question, k, vector.value if vector else None)
            seconds = perf_counter() - start
            if len(hits) < k or _token_count(hits) >= min_tokens:
                break
            k *= 2
        if reranker:
            start = perf_counter()
            best = await reranker.rerank(question.question, hits[:candidates])
            hits = [*best, *hits[candidates:]]
            seconds += perf_counter() - start
        return QuestionRetrieval(
            question_id=question.id,
            hits=hits,
            latency_ms=1000 * (seconds + (vector.seconds if vector else 0)),
        )

    async def _parse(self, config: PipelineConfig) -> _Timed[ParsedDocument]:
        key = _key("parse", config.parser, config.parser_options)

        async def work() -> _Timed[ParsedDocument]:
            parser = parser_registry.create(config.parser, config.parser_options)
            parsed = await parse_cached(parser, self._pdf_path, self._pages, self._parsed_dir)
            return _Timed(parsed.document, parsed.seconds)

        # The time of the parse itself: reading it back from the disk is not what costs.
        return (await self._stage(key, work)).value

    async def _chunk(self, config: PipelineConfig) -> _Timed[list[Chunk]]:
        document = (await self._parse(config)).value

        async def work() -> list[Chunk]:
            chunker = chunker_registry.create(config.chunker, config.chunker_options)
            return await chunker.chunk(document)

        return await self._stage(_chunks_key(config), work)

    async def _draw(self, pages: Collection[int]) -> _Timed[dict[int, bytes]]:
        """Draw pages as images. Parsers don't all find text on the same ones."""
        numbers = sorted(pages)

        async def work() -> dict[int, bytes]:
            return {
                number: await asyncio.to_thread(render_page, self._pdf_path, number)
                for number in numbers
            }

        return await self._stage(json.dumps(["draw", numbers]), work)

    async def _embed(self, config: PipelineConfig) -> _Timed[list[list[float]]]:
        chunks = (await self._chunk(config)).value

        async def work() -> list[list[float]]:
            embedder = embedder_registry.create(config.embedder or "", config.embedder_options)
            return await embedder.embed_documents([chunk.text for chunk in chunks])

        return await self._stage(_chunks_key(config) + _embedder_key(config), work)

    async def _embed_query(
        self, config: PipelineConfig, question: GoldenQuestion
    ) -> _Timed[list[float]]:
        async def work() -> list[float]:
            embedder = embedder_registry.create(config.embedder or "", config.embedder_options)
            return await embedder.embed_query(question.question)

        return await self._stage(_embedder_key(config) + question.question, work)

    async def _stage[T](self, key: str, work: Callable[[], Awaitable[T]]) -> _Timed[T]:
        """Return the stage's output, running it only for the first config that asks."""

        async def timed() -> object:
            start = perf_counter()
            value = await work()
            return _Timed(value, perf_counter() - start)

        if key not in self._stages:
            self._stages[key] = asyncio.create_task(timed())
        # Shielded: cancelling one config must not cancel a stage others wait for.
        return cast("_Timed[T]", await asyncio.shield(self._stages[key]))


def _key(stage: str, name: str | None, options: Mapping[str, JsonValue]) -> str:
    """Return a string that is equal for equal components and options."""
    return json.dumps([stage, name, options], sort_keys=True)


def _chunks_key(config: PipelineConfig) -> str:
    parse = _key("parse", config.parser, config.parser_options)
    return parse + _key("chunk", config.chunker, config.chunker_options)


def _embedder_key(config: PipelineConfig) -> str:
    return _key("embed", config.embedder, config.embedder_options)


def _token_count(hits: Sequence[ScoredChunk]) -> int:
    """Count tokens as the metrics do."""
    return sum(len(normalize_text(hit.chunk.text).split()) for hit in hits)
