"""A response served from the LLM cache must not be billed again."""

import asyncio

from llm_provider.base import CompletionResponse, TokenUsage
from llm_provider.manager import CacheManager, LLMManager


def test_cache_hit_reports_zero_usage():
    manager = LLMManager.__new__(LLMManager)
    manager.cache = CacheManager(max_size=10)
    manager.logger = __import__("logging").getLogger("test")

    from llm_provider.base import CompletionRequest, ModelTier

    messages = [{"role": "user", "content": "oi"}]
    key = CompletionRequest(messages=messages, model_tier=ModelTier.MEDIUM).generate_cache_key()
    paid = CompletionResponse(
        content="resposta",
        model="claude-sonnet-5-5",
        provider="anthropic",
        usage=TokenUsage(1200, 800, 2000, 0.0104, cache_read_tokens=300),
        finish_reason="end_turn",
    )
    manager.cache.set(key, paid, 60)

    got = asyncio.run(manager.complete(messages, model_tier=ModelTier.MEDIUM))

    assert got.content == "resposta"
    assert got.usage.total_tokens == 0
    assert got.usage.estimated_cost == 0.0
    assert got.usage.cache_read_tokens == 0
    # The stored entry keeps its original usage.
    assert paid.usage.total_tokens == 2000
