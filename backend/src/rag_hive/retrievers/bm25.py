"""BM25 retriever: ranks chunks by the words they share with the query. Needs no model."""

import math
import re
import unicodedata
from collections import Counter, defaultdict
from collections.abc import Sequence

from pydantic import Field

from rag_hive.core.models import Chunk, ScoredChunk
from rag_hive.retrievers.base import Retriever, RetrieverConfig, retriever_registry

_TOKEN = re.compile(r"\w+(?:[.,]\d+)*")


class BM25Config(RetrieverConfig):
    """The two BM25 parameters, at their usual values."""

    k1: float = Field(default=1.5, ge=0, description="How much repeating a word counts.")
    b: float = Field(default=0.75, ge=0, le=1, description="How much long chunks are penalised.")


@retriever_registry.register
class BM25Retriever(Retriever):
    """Okapi BM25 over an in-memory index.

    Words are compared without case, and numbers such as `1,234.5` stay whole. There is no
    stemming or stop word list, so every language is treated the same.
    """

    name = "bm25"
    config_model = BM25Config
    config: BM25Config

    def __init__(self, config: BM25Config | None = None) -> None:
        """Start with an empty index."""
        super().__init__(config)
        self._chunks: list[Chunk] = []
        self._lengths: list[int] = []
        self._postings: defaultdict[str, list[tuple[int, int]]] = defaultdict(list)

    async def index(
        self,
        chunks: Sequence[Chunk],
        vectors: Sequence[Sequence[float]] | None = None,  # noqa: ARG002 -- not used by BM25
    ) -> None:
        """Add `chunks` to the index. See `Retriever.index`."""
        for chunk in chunks:
            tokens = _tokenize(chunk.text)
            for token, count in Counter(tokens).items():
                self._postings[token].append((len(self._chunks), count))
            self._chunks.append(chunk)
            self._lengths.append(len(tokens))

    async def search(
        self,
        query: str,
        k: int,
        query_vector: Sequence[float] | None = None,  # noqa: ARG002 -- not used by BM25
    ) -> list[ScoredChunk]:
        """Return the `k` best chunks. See `Retriever.search`.

        Chunks that share no word with the query score 0 and come last. Ties keep index order.
        """
        total = len(self._chunks)
        scores = [0.0] * total
        mean_length = sum(self._lengths) / total if total else 0
        for token in _tokenize(query):
            postings = self._postings.get(token, [])
            rarity = math.log(1 + (total - len(postings) + 0.5) / (len(postings) + 0.5))
            for position, count in postings:
                relative_length = self._lengths[position] / mean_length
                penalty = 1 - self.config.b + self.config.b * relative_length
                gain = count * (self.config.k1 + 1) / (count + self.config.k1 * penalty)
                scores[position] += rarity * gain
        ranked = sorted(range(total), key=lambda position: -scores[position])
        return [ScoredChunk(chunk=self._chunks[i], score=scores[i]) for i in ranked[: max(k, 0)]]


def _tokenize(text: str) -> list[str]:
    """Return the lowercase words and numbers of `text`."""
    return _TOKEN.findall(unicodedata.normalize("NFKC", text).casefold())
