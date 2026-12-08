"""Anthropic server-side web tools.

With ANTHROPIC_SERVER_WEB_TOOLS=1 the client tools web_search / web_fetch go
to the API as Anthropic's server tools, a paused server turn is resumed, the
answer text is the cited text after the last result, usage is summed across
the resumed calls and each search adds its fee.
"""

import asyncio
import os
from types import SimpleNamespace
from unittest.mock import AsyncMock

os.environ.setdefault("ANTHROPIC_API_KEY", "test-key-for-unit-tests")

from llm_provider.anthropic_provider import (  # noqa: E402
    WEB_SEARCH_FEE_USD,
    AnthropicProvider,
    _final_text,
    _server_tool_uses,
)
from llm_provider.base import CompletionRequest  # noqa: E402

_CONFIG = {
    "api_key": "test-key",
    "models": {
        "claude-sonnet-5-5": {
            "model_id": "claude-sonnet-5-5",
            "tier": "medium",
            "context_window": 1000000,
            "max_tokens": 128000,
            "input_price_per_1k": 0.002,
            "output_price_per_1k": 0.01,
        },
    },
}

_FUNCS = [
    {"name": name, "description": name, "parameters": {"type": "object", "properties": {"q": {"type": "string"}}}}
    for name in ("web_search", "web_fetch", "lp_consultar_metodo")
]


def _model(model_id):
    return type("MC", (), {"model_id": model_id, "supports_functions": True, "context_window": 1000000, "max_tokens": 128000})()


def _request(**kw):
    base = dict(messages=[{"role": "system", "content": "S."}, {"role": "user", "content": "Pesquise."}], max_tokens=1000, functions=_FUNCS)
    base.update(kw)
    return CompletionRequest(**base)


def _tools(monkeypatch, flag, model):
    monkeypatch.setenv("ANTHROPIC_SERVER_WEB_TOOLS", flag)
    p = AnthropicProvider(_CONFIG)
    return {t["name"]: t for t in p._build_api_request(_request(), _model(model))["tools"]}


def test_flag_swaps_web_tools_for_server_tools(monkeypatch):
    tools = _tools(monkeypatch, "1", "claude-sonnet-5-5")
    assert tools["web_search"]["type"] == "web_search_20260209"
    assert tools["web_search"]["max_uses"] == 5
    assert tools["web_fetch"]["type"] == "web_fetch_20260209"
    assert "input_schema" not in tools["web_search"]
    assert "input_schema" in tools["lp_consultar_metodo"], "client tools are untouched"


def test_haiku_gets_basic_server_tools(monkeypatch):
    tools = _tools(monkeypatch, "1", "claude-haiku-5-5")
    assert tools["web_search"]["type"] == "web_search_20250305"
    assert tools["web_fetch"]["type"] == "web_fetch_20250910"


def test_without_flag_tools_stay_client_side(monkeypatch):
    tools = _tools(monkeypatch, "0", "claude-sonnet-5-5")
    assert "type" not in tools["web_search"]
    assert "input_schema" in tools["web_search"]


def test_final_text_joins_cited_blocks_after_last_result():
    blocks = [
        {"type": "text", "text": "Vou buscar."},
        {"type": "server_tool_use", "id": "s1", "name": "web_search", "input": {"query": "bolo de pote"}},
        {"type": "web_search_tool_result", "tool_use_id": "s1", "content": []},
        {"type": "text", "text": "O mercado "},
        {"type": "text", "text": "cresceu", "citations": [{"url": "https://x"}]},
        {"type": "text", "text": " em 2026."},
    ]
    assert _final_text(blocks) == "O mercado cresceu em 2026."
    assert _server_tool_uses(blocks) == [{"tool": "claude_web_search", "input": {"query": "bolo de pote"}}]
    assert _final_text([{"type": "text", "text": "a"}, {"type": "text", "text": "b"}]) == "b", "legacy: last text block"


def _usage(inp, out, searches):
    return SimpleNamespace(
        input_tokens=inp, output_tokens=out, cache_read_input_tokens=0, cache_creation_input_tokens=0,
        cache_creation=None, server_tool_use=SimpleNamespace(web_search_requests=searches),
    )


def test_complete_resumes_pause_turn_and_bills_searches(monkeypatch):
    monkeypatch.setenv("ANTHROPIC_SERVER_WEB_TOOLS", "1")
    p = AnthropicProvider(_CONFIG)
    first = SimpleNamespace(
        id="m1", stop_reason="pause_turn", usage=_usage(1000, 50, 2),
        content=[
            {"type": "server_tool_use", "id": "s1", "name": "web_search", "input": {"query": "a"}},
            {"type": "web_search_tool_result", "tool_use_id": "s1", "content": []},
            {"type": "server_tool_use", "id": "s2", "name": "web_search", "input": {"query": "b"}},
        ],
    )
    second = SimpleNamespace(
        id="m2", stop_reason="end_turn", usage=_usage(3000, 200, 1),
        content=[
            {"type": "web_search_tool_result", "tool_use_id": "s2", "content": []},
            {"type": "text", "text": "Resposta "},
            {"type": "text", "text": "citada."},
        ],
    )
    create = AsyncMock(side_effect=[first, second])
    p.client = SimpleNamespace(messages=SimpleNamespace(create=create))

    req = _request(model="claude-sonnet-5-5")
    resp = asyncio.run(p.complete(req))

    assert create.await_count == 2
    resumed = create.await_args_list[1].kwargs["messages"]
    assert resumed[-1]["role"] == "assistant"
    assert [b["type"] for b in resumed[-1]["content"]] == ["server_tool_use", "web_search_tool_result", "server_tool_use"]
    assert resp.content == "Resposta citada."
    assert resp.finish_reason == "end_turn"
    assert resp.usage.input_tokens == 4000
    assert resp.usage.output_tokens == 250
    assert [u["input"]["query"] for u in resp.server_tool_uses] == ["a", "b"]

    no_fee = p.estimate_cost(4000, 250, resp.model, cache_read_tokens=0, cache_creation_tokens=0, cache_creation_1h_tokens=0)
    assert abs(resp.usage.estimated_cost - no_fee - 3 * WEB_SEARCH_FEE_USD) < 1e-9


def _end(text="ok"):
    return SimpleNamespace(id="m", stop_reason="end_turn", usage=_usage(10, 5, 0), content=[{"type": "text", "text": text}])


def test_long_outputs_carry_their_own_timeout(monkeypatch):
    """Above 16k tokens the SDK refuses an untimed non-streaming call."""
    monkeypatch.setenv("ANTHROPIC_SERVER_WEB_TOOLS", "0")
    p = AnthropicProvider(_CONFIG)
    create = AsyncMock(side_effect=[_end(), _end()])
    p.client = SimpleNamespace(messages=SimpleNamespace(create=create))

    asyncio.run(p.complete(_request(model="claude-sonnet-5-5", max_tokens=32000)))
    long_call = create.await_args_list[0].kwargs
    assert long_call["max_tokens"] == 32000, "no longer capped at 16384"
    assert long_call["timeout"] >= 600

    asyncio.run(p.complete(_request(model="claude-sonnet-5-5", max_tokens=8000)))
    assert "timeout" not in create.await_args_list[1].kwargs
