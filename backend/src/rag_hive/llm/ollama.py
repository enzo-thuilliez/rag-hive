"""Ollama provider: local models served by `ollama serve` (the default, ADR-005)."""

from collections.abc import Sequence

import httpx
from pydantic import BaseModel, Field, JsonValue, ValidationError

from rag_hive.config import get_settings
from rag_hive.llm.base import LLMConfig, LLMMessage, LLMProvider, LLMResponse, llm_registry

_CHECK_SECONDS = 2.0
"""How long `OllamaProvider.missing` waits for a local server."""


class OllamaError(RuntimeError):
    """Base class for Ollama failures."""


class OllamaUnavailableError(OllamaError):
    """Ollama did not answer: not running, unreachable or too slow."""


class OllamaResponseError(OllamaError):
    """Ollama answered with an error status, an unusable body or a truncated structured reply."""


class OllamaConfig(LLMConfig):
    """Which Ollama model to use and where the server listens. Defaults come from `Settings`."""

    model: str = Field(default_factory=lambda: get_settings().llm_model)
    base_url: str = Field(default_factory=lambda: get_settings().ollama_base_url)
    timeout_seconds: float = Field(default_factory=lambda: get_settings().llm_timeout_seconds, gt=0)
    seed: int = Field(default=0, description="Sampling seed, fixed so runs can be repeated.")
    think: bool = Field(
        default=False, description="Let reasoning models such as Qwen3 think before replying."
    )


class _ChatMessage(BaseModel):
    """The `message` of a chat reply. Other keys are ignored."""

    content: str


class _ChatReply(BaseModel):
    """The parts of a `POST /api/chat` reply used here. Other keys are ignored."""

    model: str
    message: _ChatMessage
    done_reason: str | None = None
    prompt_eval_count: int | None = None
    eval_count: int | None = None


class _Model(BaseModel):
    """A downloaded model. Other keys are ignored."""

    name: str


class _ModelList(BaseModel):
    """A `GET /api/tags` reply."""

    models: list[_Model]


@llm_registry.register
class OllamaProvider(LLMProvider):
    """Chat completions through Ollama's HTTP API (`POST /api/chat`)."""

    name = "ollama"
    config_model = OllamaConfig
    config: OllamaConfig

    @classmethod
    def missing(cls) -> str | None:
        """Return what to start or download, if the default model can't be used."""
        config = cls.config_model()
        try:
            response = httpx.get(f"{config.base_url}/api/tags", timeout=_CHECK_SECONDS)
            models = _ModelList.model_validate_json(response.raise_for_status().content).models
        except (httpx.HTTPError, ValidationError):
            return f"start Ollama at {config.base_url}"
        # Ollama lists `name` as `name:latest`.
        if {config.model, f"{config.model}:latest"}.isdisjoint(model.name for model in models):
            return f"run `ollama pull {config.model}`"
        return None

    transport: httpx.AsyncBaseTransport | None = None
    """HTTP transport, or None for the network. Tests set a mock."""

    async def complete(
        self,
        messages: Sequence[LLMMessage],
        *,
        temperature: float = 0.0,
        max_tokens: int | None = None,
    ) -> LLMResponse:
        """Return the model's reply. See `LLMProvider.complete`.

        Raises:
            OllamaUnavailableError: If Ollama is unreachable or times out.
            OllamaResponseError: If it answers with an error or an unusable body.
        """
        reply = await self._chat(messages, temperature=temperature, max_tokens=max_tokens)
        return LLMResponse(
            text=reply.message.content,
            model=reply.model,
            prompt_tokens=reply.prompt_eval_count,
            completion_tokens=reply.eval_count,
        )

    async def complete_structured[M: BaseModel](
        self,
        messages: Sequence[LLMMessage],
        schema: type[M],
        *,
        temperature: float = 0.0,
    ) -> M:
        """Return the reply parsed into `schema`. See `LLMProvider.complete_structured`.

        Raises:
            OllamaUnavailableError: If Ollama is unreachable or times out.
            OllamaResponseError: If it answers with an error, or stops before the JSON is whole.
            pydantic.ValidationError: If the reply does not match `schema`.
        """
        reply = await self._chat(
            messages, temperature=temperature, response_format=schema.model_json_schema()
        )
        if reply.done_reason == "length":
            msg = f"{self.config.model} ran out of tokens before finishing its {schema.__name__}"
            raise OllamaResponseError(msg)
        return schema.model_validate_json(reply.message.content)

    async def _chat(
        self,
        messages: Sequence[LLMMessage],
        *,
        temperature: float,
        max_tokens: int | None = None,
        response_format: dict[str, JsonValue] | None = None,
    ) -> _ChatReply:
        """Send one non-streaming chat request and return the checked reply."""
        options: dict[str, JsonValue] = {"temperature": temperature, "seed": self.config.seed}
        if max_tokens is not None:
            options["num_predict"] = max_tokens
        body: dict[str, JsonValue] = {
            "model": self.config.model,
            "messages": [message.model_dump() for message in messages],
            "stream": False,
            "think": self.config.think,
            "options": options,
        }
        if response_format is not None:
            body["format"] = response_format

        where = self.config.base_url
        try:
            async with httpx.AsyncClient(
                base_url=where, timeout=self.config.timeout_seconds, transport=self.transport
            ) as client:
                response = await client.post("/api/chat", json=body)
        except httpx.TimeoutException as error:
            msg = f"Ollama at {where} did not answer within {self.config.timeout_seconds:g} s"
            raise OllamaUnavailableError(msg) from error
        except httpx.TransportError as error:
            msg = f"cannot reach Ollama at {where}: is `ollama serve` running?"
            raise OllamaUnavailableError(msg) from error

        if response.is_error:
            msg = f"Ollama returned {response.status_code}: {response.text[:500]}"
            raise OllamaResponseError(msg)
        try:
            return _ChatReply.model_validate_json(response.content)
        except ValidationError as error:
            msg = f"Ollama returned an unexpected body: {response.text[:500]}"
            raise OllamaResponseError(msg) from error
