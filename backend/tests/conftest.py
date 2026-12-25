"""Shared fixtures."""

from collections.abc import Iterator

import pytest
from fastapi.testclient import TestClient

from rag_hive.llm import OllamaProvider
from rag_hive.main import create_app


@pytest.fixture(autouse=True)
def everything_installed(monkeypatch: pytest.MonkeyPatch) -> None:
    """Act as if every extra and the LLM were there, whatever this machine has."""
    monkeypatch.setattr("rag_hive.core.component.find_spec", lambda name: name)
    monkeypatch.setattr(OllamaProvider, "missing", classmethod(lambda _cls: None))


@pytest.fixture
def client() -> Iterator[TestClient]:
    """A test client on a fresh app, so dependency overrides don't leak between tests."""
    with TestClient(create_app()) as test_client:
        yield test_client


@pytest.fixture
def anyio_backend() -> str:
    """Run async tests on asyncio only, the event loop the app uses."""
    return "asyncio"
