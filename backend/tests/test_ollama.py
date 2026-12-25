import json
from collections.abc import Callable

import httpx
import pytest
from pydantic import BaseModel, ValidationError

from rag_hive.config import Settings
from rag_hive.llm import (
    LLMMessage,
    OllamaConfig,
    OllamaProvider,
    OllamaResponseError,
    OllamaUnavailableError,
    create_llm,
)

QUESTION = [LLMMessage(role="user", content="How old is the hive?")]


class Age(BaseModel):
    years: int


def provider(handler: Callable[[httpx.Request], httpx.Response]) -> OllamaProvider:
    llm = OllamaProvider(OllamaConfig(model="tiny", base_url="http://ollama.test"))
    llm.transport = httpx.MockTransport(handler)
    return llm


def reply(content: str, **extra: object) -> httpx.Response:
    message = {"role": "assistant", "content": content}
    return httpx.Response(200, json={"model": "tiny", "message": message, "done": True} | extra)


@pytest.mark.anyio
async def test_complete_sends_the_chat_and_reads_the_usage() -> None:
    sent: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        sent.append(request)
        return reply("Three.", prompt_eval_count=12, eval_count=3)

    response = await provider(handler).complete(QUESTION, temperature=0.2, max_tokens=50)

    assert (response.text, response.model) == ("Three.", "tiny")
    assert (response.prompt_tokens, response.completion_tokens) == (12, 3)
    assert str(sent[0].url) == "http://ollama.test/api/chat"
    assert json.loads(sent[0].content) == {
        "model": "tiny",
        "messages": [{"role": "user", "content": "How old is the hive?"}],
        "stream": False,
        "think": False,
        "options": {"temperature": 0.2, "seed": 0, "num_predict": 50},
    }


@pytest.mark.anyio
async def test_structured_reply_is_constrained_and_validated() -> None:
    sent: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        sent.append(request)
        return reply('{"years": 3}')

    assert await provider(handler).complete_structured(QUESTION, Age) == Age(years=3)
    assert json.loads(sent[0].content)["format"] == Age.model_json_schema()


@pytest.mark.anyio
@pytest.mark.parametrize("content", ["three", '{"years": "old"}', "{}"])
async def test_structured_reply_that_does_not_match_is_rejected(content: str) -> None:
    with pytest.raises(ValidationError):
        await provider(lambda _: reply(content)).complete_structured(QUESTION, Age)


@pytest.mark.anyio
async def test_truncated_structured_reply_says_so() -> None:
    llm = provider(lambda _: reply('{"years":', done_reason="length"))

    with pytest.raises(OllamaResponseError, match="ran out of tokens"):
        await llm.complete_structured(QUESTION, Age)


@pytest.mark.anyio
@pytest.mark.parametrize(
    ("error", "message"),
    [
        (httpx.ConnectError("refused"), "ollama serve"),
        (httpx.ReadTimeout("slow"), "did not answer within"),
    ],
)
async def test_unreachable_server_has_its_own_error(error: Exception, message: str) -> None:
    def handler(_: httpx.Request) -> httpx.Response:
        raise error

    with pytest.raises(OllamaUnavailableError, match=message):
        await provider(handler).complete(QUESTION)


@pytest.mark.anyio
@pytest.mark.parametrize(
    ("response", "message"),
    [
        (httpx.Response(404, json={"error": "model 'tiny' not found"}), "404.*not found"),
        (httpx.Response(200, text="<html>"), "unexpected body"),
        (httpx.Response(200, json={"done": True}), "unexpected body"),
    ],
)
async def test_unusable_answers_are_reported(response: httpx.Response, message: str) -> None:
    with pytest.raises(OllamaResponseError, match=message):
        await provider(lambda _: response).complete(QUESTION)


def test_create_llm_is_configured_from_settings() -> None:
    settings = Settings(
        llm_model="qwen3:4b", ollama_base_url="http://box:11434", llm_timeout_seconds=5
    )

    assert create_llm(settings).config == OllamaConfig(
        model="qwen3:4b", base_url="http://box:11434", timeout_seconds=5
    )
