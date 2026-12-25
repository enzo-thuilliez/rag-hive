"""Parsers turn a PDF into a `ParsedDocument` (ordered elements with page and bbox).

Implementations live in this package, one module each, and register with
`@parser_registry.register`.
Importing this package registers them all.
"""

from rag_hive.core.registry import import_components
from rag_hive.parsers.base import Parser, ParserConfig, parser_registry

import_components(__name__, __path__)

__all__ = ["Parser", "ParserConfig", "parser_registry"]
