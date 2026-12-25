"""Shared fixtures."""

from collections.abc import Iterator
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from rag_hive.llm import OllamaProvider
from rag_hive.main import create_app


@pytest.fixture(autouse=True)
def everything_installed(monkeypatch: pytest.MonkeyPatch) -> None:
    """Act as if every extra and the LLM were there, whatever this machine has."""
    monkeypatch.setattr("rag_hive.core.component.find_spec", lambda name: name)
    monkeypatch.setattr(OllamaProvider, "missing", classmethod(lambda _cls: None))


@pytest.fixture(autouse=True)
def _parsed_dir(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    """Keep the documents parsed by a test out of `data/`."""
    monkeypatch.setenv("PARSED_DIR", str(tmp_path / "parsed"))


@pytest.fixture
def client() -> Iterator[TestClient]:
    """A test client on a fresh app, so dependency overrides don't leak between tests."""
    with TestClient(create_app()) as test_client:
        yield test_client


@pytest.fixture
def anyio_backend() -> str:
    """Run async tests on asyncio only, the event loop the app uses."""
    return "asyncio"
