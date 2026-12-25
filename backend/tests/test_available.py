import httpx
import pytest

from rag_hive.benchmark.available import available_components
from rag_hive.benchmark.grid import build_grid
from rag_hive.chunkers import chunker_registry
from rag_hive.config import get_settings
from rag_hive.llm import OllamaProvider
from rag_hive.parsers import parser_registry

CHECK_OLLAMA = OllamaProvider.missing
"""The real check, read before the fixture that replaces it."""


def test_everything_is_available_when_installed() -> None:
    available = available_components()

    assert available.parsers == parser_registry.names()
    assert available.chunkers == chunker_registry.names()
    assert available.left_out == []


def test_a_bare_install_runs_no_component_that_would_fail(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr("rag_hive.core.component.find_spec", lambda _name: None)
    monkeypatch.setattr(OllamaProvider, "missing", classmethod(lambda _cls: "start Ollama"))

    left_out = {item.name: str(item) for item in available_components().left_out}
    grid = build_grid()

    assert {name for config in grid for name in config.components}.isdisjoint(left_out)
    assert {config.retriever for config in grid} == {"bm25"}
    assert sorted(left_out) == [
        "agentic",
        "colpali",
        "dense",
        "docling",
        "hybrid",
        "semantic",
        "sentence-transformers",
    ]
    assert left_out["semantic"] == "semantic chunker (run `uv sync --extra embeddings`)"
    assert left_out["agentic"] == "agentic chunker (start Ollama)"


def test_a_component_asked_by_name_stays(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr("rag_hive.core.component.find_spec", lambda _name: None)

    (config,) = build_grid(["docling"], ["semantic"], retrievers=["dense"])

    assert config.components == ["docling", "semantic", "sentence-transformers", "dense"]


@pytest.mark.parametrize(
    ("reply", "expected"),
    [
        (httpx.Response(200, json={"models": [{"name": "{model}"}]}), None),
        (httpx.Response(200, json={"models": [{"name": "other"}]}), "run `ollama pull {model}`"),
        (httpx.Response(500), "start Ollama at {url}"),
        (httpx.ConnectError("refused"), "start Ollama at {url}"),
    ],
)
def test_ollama_needs_a_server_and_the_model(
    monkeypatch: pytest.MonkeyPatch,
    reply: httpx.Response | httpx.ConnectError,
    expected: str | None,
) -> None:
    settings = get_settings()

    def get(url: str, **_: object) -> httpx.Response:
        assert url == f"{settings.ollama_base_url}/api/tags"
        if isinstance(reply, httpx.ConnectError):
            raise reply
        text = reply.text.replace("{model}", settings.llm_model)
        return httpx.Response(reply.status_code, text=text, request=httpx.Request("GET", url))

    monkeypatch.setattr(httpx, "get", get)

    filled = expected and expected.format(model=settings.llm_model, url=settings.ollama_base_url)
    assert CHECK_OLLAMA() == filled
