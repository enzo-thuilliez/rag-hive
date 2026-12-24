"""Fakes for agent tests: an LLM with scripted replies and a bus with one open run."""

from collections.abc import Sequence

from pydantic import BaseModel

from rag_hive.agents.context import AgentContext
from rag_hive.events.bus import RunEventBus
from rag_hive.events.schema import AgentEvent
from rag_hive.llm import LLMMessage, LLMProvider, LLMResponse

RUN_ID = "run-1"


class FakeLLM(LLMProvider):
    """Returns the given replies in order. An exception among them is raised instead."""

    name = "fake"

    def __init__(self, *replies: BaseModel | str | Exception) -> None:
        super().__init__()
        self.replies = list(replies)
        self.prompts: list[str] = []

    def _next(self, messages: Sequence[LLMMessage]) -> BaseModel | str:
        self.prompts.append("\n".join(message.content for message in messages))
        reply = self.replies.pop(0)
        if isinstance(reply, Exception):
            raise reply
        return reply

    async def complete(
        self,
        messages: Sequence[LLMMessage],
        *,
        temperature: float = 0.0,
        max_tokens: int | None = None,
    ) -> LLMResponse:
        del temperature, max_tokens
        reply = self._next(messages)
        assert isinstance(reply, str)
        return LLMResponse(text=reply, model="fake")

    async def complete_structured[M: BaseModel](
        self, messages: Sequence[LLMMessage], schema: type[M], *, temperature: float = 0.0
    ) -> M:
        del temperature
        reply = self._next(messages)
        assert isinstance(reply, BaseModel)
        return schema.model_validate(reply.model_dump())


def fake_context(*replies: BaseModel | str | Exception) -> tuple[AgentContext, RunEventBus]:
    bus = RunEventBus()
    bus.open(RUN_ID)
    return AgentContext(llm=FakeLLM(*replies), events=bus), bus


async def published(bus: RunEventBus) -> list[AgentEvent]:
    """Close the run and return everything published to it."""
    bus.close(RUN_ID)
    return [event async for event in bus.stream(RUN_ID, None)]


def types(events: Sequence[AgentEvent]) -> list[str]:
    return [event.type for event in events]
