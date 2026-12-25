"""Application settings, loaded from the environment and the repo-root `.env`.

Every tunable value lives here. Code receives a `Settings` instance from `get_settings()`
(injected with FastAPI `Depends` in routes) instead of reading the environment itself.
"""

from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import Field, PositiveInt
from pydantic_settings import BaseSettings, SettingsConfigDict

REPO_ROOT = Path(__file__).resolve().parents[3]
"""Repository root (`backend/src/rag_hive/config.py` is three levels below it)."""

type LLMProviderName = Literal["ollama"]
"""Registry names (`llm_registry`) of the LLM providers `Settings` accepts.

Local only: no paid API at runtime (ADR-005).
"""

type EmbeddingProviderName = Literal["sentence-transformers"]
"""Registry names (`embedder_registry`) of the embedders `Settings` accepts.

Local only: no paid API at runtime (ADR-005).
"""

type LogLevel = Literal["critical", "error", "warning", "info", "debug"]
"""Log levels accepted by uvicorn."""


class Settings(BaseSettings):
    """Runtime configuration. Field names map to upper-case environment variables."""

    model_config = SettingsConfigDict(
        env_file=REPO_ROOT / ".env",
        env_file_encoding="utf-8",
        env_ignore_empty=True,
        extra="ignore",
        frozen=True,
    )

    backend_host: str = "127.0.0.1"
    backend_port: int = Field(default=8000, ge=1, le=65535)
    backend_reload: bool = False
    cors_origins: list[str] = Field(default_factory=lambda: ["http://localhost:5173"])
    log_level: LogLevel = "info"
    sse_keepalive_seconds: float = Field(
        default=15.0, gt=0, description="Longest silence on a run's event stream."
    )

    llm_provider: LLMProviderName = "ollama"
    llm_model: str = "qwen3:8b"
    ollama_base_url: str = "http://127.0.0.1:11434"
    llm_timeout_seconds: float = Field(default=300.0, gt=0)
    generated_questions: int = Field(
        default=40, ge=1, description="Pages to ask a question about, without a golden set."
    )
    embedding_provider: EmbeddingProviderName = "sentence-transformers"
    embedding_model: str = "BAAI/bge-m3"
    reranker_model: str = "BAAI/bge-reranker-v2-m3"
    page_image_model: str = "ModernVBERT/colmodernvbert-hf"

    corpus_manifest_path: Path = REPO_ROOT / "data" / "corpus" / "manifest.yaml"
    corpus_raw_dir: Path = REPO_ROOT / "data" / "corpus" / "raw"
    corpus_derived_dir: Path = REPO_ROOT / "data" / "corpus" / "derived"
    golden_dir: Path = REPO_ROOT / "data" / "golden"
    review_dir: Path = REPO_ROOT / "data" / "reviews"
    upload_dir: Path = REPO_ROOT / "data" / "uploads"
    run_dir: Path = REPO_ROOT / "data" / "runs"
    max_upload_mb: int = Field(default=100, ge=1)
    max_running_runs: int = Field(
        default=1, ge=1, description="Runs of the dashboard going on at once."
    )
    worker_concurrency: int = Field(
        default=4, ge=1, description="Pipelines a run of the dashboard executes at once."
    )
    parsed_dir: Path = REPO_ROOT / "data" / "parsed"
    benchmark_dir: Path = REPO_ROOT / "data" / "benchmarks"
    benchmark_ks: list[PositiveInt] = Field(default=[1, 3, 5, 10], min_length=1)
    benchmark_token_budgets: list[PositiveInt] = Field(
        default=[2000, 1000, 500], min_length=1, description="Configs are ranked on the first one."
    )
    corpus_download_timeout_seconds: float = Field(default=120.0, gt=0)
    corpus_user_agent: str = "rag-hive-corpus/0.1 (+https://github.com/enzo-thuilliez/rag-hive)"


@lru_cache
def get_settings() -> Settings:
    """Return the process-wide settings, read once on first call."""
    return Settings()
