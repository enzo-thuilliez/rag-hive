import sys
from collections.abc import Iterator
from types import SimpleNamespace

import pytest

from rag_hive.embedders import SentenceTransformerConfig, SentenceTransformerEmbedder
from rag_hive.embedders.sentence_transformer import EmbeddingsNotInstalledError, _load_model

pytestmark = pytest.mark.anyio


class FakeVectors(list[list[float]]):
    def tolist(self) -> list[list[float]]:
        return list(self)


class FakeModel:
    """Stands in for `SentenceTransformer`. Vectors are the text's length and its kind."""

    loaded: list[tuple[str, str | None]]
    options: list[dict[str, object]]

    def __init__(self, model: str, device: str | None = None) -> None:
        self.loaded.append((model, device))

    def encode_document(self, inputs: list[str], **options: object) -> FakeVectors:
        self.options.append(options)
        return FakeVectors([float(len(text)), 0.0] for text in inputs)

    def encode_query(self, inputs: list[str], **options: object) -> FakeVectors:
        self.options.append(options)
        return FakeVectors([float(len(text)), 1.0] for text in inputs)

    def get_embedding_dimension(self) -> int | None:
        return 2


@pytest.fixture(autouse=True)
def fake_model(monkeypatch: pytest.MonkeyPatch) -> Iterator[type[FakeModel]]:
    FakeModel.loaded, FakeModel.options = [], []
    library = SimpleNamespace(SentenceTransformer=FakeModel)
    monkeypatch.setitem(sys.modules, "sentence_transformers", library)
    _load_model.cache_clear()
    yield FakeModel
    _load_model.cache_clear()


def embedder(**options: object) -> SentenceTransformerEmbedder:
    return SentenceTransformerEmbedder(SentenceTransformerConfig.model_validate(options))


async def test_documents_and_queries_use_their_own_prompt() -> None:
    assert await embedder().embed_documents(["a", "bcd"]) == [[1, 0], [3, 0]]
    assert await embedder().embed_query("ab") == [2, 1]


async def test_no_text_loads_no_model(fake_model: type[FakeModel]) -> None:
    assert await embedder().embed_documents([]) == []
    assert fake_model.loaded == []


async def test_model_is_loaded_once_per_model_and_device(fake_model: type[FakeModel]) -> None:
    await embedder().embed_query("a")
    await embedder(batch_size=4).embed_query("b")
    assert embedder().dimension == 2
    await embedder(device="cpu").embed_query("c")

    assert fake_model.loaded == [("BAAI/bge-m3", None), ("BAAI/bge-m3", "cpu")]


async def test_options_reach_the_model(fake_model: type[FakeModel]) -> None:
    await embedder(batch_size=4, normalize=False).embed_documents(["a"])

    assert fake_model.options == [
        {"batch_size": 4, "normalize_embeddings": False, "show_progress_bar": False}
    ]


async def test_missing_library_says_how_to_install_it(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setitem(sys.modules, "sentence_transformers", None)

    with pytest.raises(EmbeddingsNotInstalledError, match="uv sync --extra embeddings"):
        await embedder().embed_query("a")
