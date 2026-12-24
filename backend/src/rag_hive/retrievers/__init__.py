"""Retrievers index chunks and return the most relevant ones for a query.

Retrievers never embed: those that need vectors get them from the caller (ADR-009).
Implementations register with `@retriever_registry.register`.
Importing this package registers them all.
"""

from rag_hive.core.registry import import_components
from rag_hive.retrievers.base import Retriever, RetrieverConfig, retriever_registry

import_components(__name__, __path__)

__all__ = ["Retriever", "RetrieverConfig", "retriever_registry"]
