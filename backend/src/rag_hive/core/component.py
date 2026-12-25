"""Common base for parsers, chunkers, embedders, retrievers and LLM providers."""

from abc import ABC
from importlib.util import find_spec
from typing import ClassVar

from pydantic import BaseModel, ConfigDict


def missing_extra(module: str, extra: str) -> str | None:
    """Return the command that installs `extra` if its top-level `module` is missing."""
    return None if find_spec(module) else f"run `uv sync --extra {extra}`"


class ComponentConfig(BaseModel):
    """Base for a component's options. Subclass it to add typed, validated fields."""

    model_config = ConfigDict(frozen=True, extra="forbid")


class Component(ABC):
    """A named, configurable pipeline component.

    Subclasses set `name` (the registry key, stable across releases since benchmark results
    reference it) and, when they take options, `config_model`.
    """

    name: ClassVar[str]
    config_model: ClassVar[type[ComponentConfig]] = ComponentConfig

    @classmethod
    def missing(cls) -> str | None:
        """Return what to do before this component can run here, or None if it can.

        It is quick and loads nothing. Components that need an extra or a server override it.
        May block for a moment.
        """
        return None

    def __init__(self, config: ComponentConfig | None = None) -> None:
        """Store the validated config, or the defaults of `config_model` when none is given.

        Raises:
            TypeError: If `config` is not an instance of this component's `config_model`.
        """
        if config is None:
            config = self.config_model()
        if not isinstance(config, self.config_model):
            msg = (
                f"{type(self).__name__} expects {self.config_model.__name__}, "
                f"got {type(config).__name__}"
            )
            raise TypeError(msg)
        self.config = config


def summary(component: type[Component]) -> str:
    """Return the first line of a component's docstring."""
    return (component.__doc__ or "").strip().partition("\n")[0]
