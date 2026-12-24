"""Which registered components can run here. Some need an extra, or the local LLM."""

from dataclasses import dataclass, field

from rag_hive.chunkers import chunker_registry
from rag_hive.core.component import Component
from rag_hive.core.registry import Registry
from rag_hive.embedders import embedder_registry
from rag_hive.parsers import parser_registry
from rag_hive.retrievers import retriever_registry


@dataclass(frozen=True, slots=True)
class LeftOut:
    """A registered component that can't run here."""

    kind: str
    name: str
    reason: str

    def __str__(self) -> str:
        """Render it for the dashboard and the report."""
        return f"{self.name} {self.kind} ({self.reason})"


@dataclass(frozen=True, slots=True)
class AvailableComponents:
    """The names of the components that can run, and those that can't."""

    parsers: list[str]
    chunkers: list[str]
    embedders: list[str]
    retrievers: list[str]
    left_out: list[LeftOut] = field(default_factory=list)


def available_components() -> AvailableComponents:
    """Check every registered component. Blocking: it may ask the LLM server.

    A retriever that needs vectors is left out when no embedder can run.
    """
    left_out: list[LeftOut] = []
    parsers = _available("parser", parser_registry, left_out)
    chunkers = _available("chunker", chunker_registry, left_out)
    embedders = _available("embedder", embedder_registry, left_out)
    retrievers = _available("retriever", retriever_registry, left_out)
    if not embedders:
        blind = [name for name in retrievers if retriever_registry.get(name).uses_embeddings]
        left_out += [LeftOut("retriever", name, "no embedder can run") for name in blind]
        retrievers = [name for name in retrievers if name not in blind]
    return AvailableComponents(parsers, chunkers, embedders, retrievers, left_out)


def _available[T: Component](
    kind: str, registry: Registry[T], left_out: list[LeftOut]
) -> list[str]:
    """Return the names that can run, and add the others to `left_out`."""
    names = []
    for name in registry.names():
        reason = registry.get(name).missing()
        if reason is None:
            names.append(name)
        else:
            left_out.append(LeftOut(kind, name, reason))
    return names
