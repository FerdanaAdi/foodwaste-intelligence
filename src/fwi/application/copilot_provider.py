"""Provider-independent inference interface. Interface only: no provider ships in src/.

A provider is a pure function of one ProviderRequest. It has no tools, no database or session
handle, no callback into FWI and no way to choose a site, recommendation or evidence source.
Whatever it returns is untrusted and is validated against the server-held snapshot.
"""
from typing import Protocol
from fwi.application.copilot_contract import ProviderRequest


class InferenceProvider(Protocol):
    name: str

    async def generate(self, request: ProviderRequest) -> object:
        """Return a mapping or ProviderResult. Called at most once per request, never retried."""
        ...
