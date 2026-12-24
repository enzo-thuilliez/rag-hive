"""Rerankers reorder a retriever's results (ADR-012).

Implementations register with `@reranker_registry.register`.
Importing this package registers them all.
"""

from rag_hive.core.registry import import_components
from rag_hive.rerankers.base import Reranker, RerankerConfig, reranker_registry

import_components(__name__, __path__)

__all__ = ["Reranker", "RerankerConfig", "reranker_registry"]
