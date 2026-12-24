"""Chunkers split a `ParsedDocument` into `Chunk`s that keep their provenance.

Async, because semantic and agentic chunkers call models. Implementations register with
`@chunker_registry.register`.
Importing this package registers them all.
"""

from rag_hive.chunkers.base import Chunker, ChunkerConfig, chunker_registry
from rag_hive.core.registry import import_components

import_components(__name__, __path__)

__all__ = ["Chunker", "ChunkerConfig", "chunker_registry"]
