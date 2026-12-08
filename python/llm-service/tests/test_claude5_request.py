"""Claude 5.x request shape.

Claude Opus/Sonnet/Haiku 5.5 (and Fable/Mythos) return 400 for sampling
params, fixed thinking budgets and forced tool_choice. The provider must leave
those out for 5.x while keeping the old behaviour for 4.x models.
"""

import os

os.environ.setdefault("ANTHROPIC_API_KEY", "test-key-for-unit-tests")

from llm_provider.anthropic_provider import AnthropicProvider, _is_claude_5_family
from llm_provider.base import CompletionRequest, compute_token_cost

_CONFIG = {
    "api_key": "test-key",
    "models": {
        "claude-sonnet-5-5": {
            "model_id": "claude-sonnet-5-5",
            "tier": "medium",
            "context_window": 1000000,
            "max_tokens": 128000,
        },
    },
}

_FUNCS = [
    {
        "name": "buscar_headlines",
        "description": "Busca headlines no acervo",
        "parameters": {"type": "object", "properties": {"forma": {"type": "string"}}},
    }
]


def _model(model_id: str):
    return type(
        "MC",
        (),
        {"model_id": model_id, "supports_functions": True, "context_window": 1000000, "max_tokens": 128000},
    )()


def _request(**kw):
    base = dict(
        messages=[{"role": "system", "content": "Sistema."}, {"role": "user", "content": "Oi."}],
        temperature=0.3,
        top_p=0.9,
        max_tokens=1000,
        functions=_FUNCS,
    )
    base.update(kw)
    return CompletionRequest(**base)


def test_family_detection():
    for m in ["claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5", "claude-opus-5", "claude-fable-5-2"]:
        assert _is_claude_5_family(m), m
    for m in ["claude-opus-4-6", "claude-sonnet-4-5-20250929", "claude-haiku-4-5-20251001", "gpt-5.1", ""]:
        assert not _is_claude_5_family(m), m


def test_claude5_drops_sampling_params():
    api = AnthropicProvider(_CONFIG)._build_api_request(_request(), _model("claude-sonnet-5-5"))
    assert "temperature" not in api
    assert "top_p" not in api


def test_claude5_maps_forced_tool_choice_to_auto():
    p = AnthropicProvider(_CONFIG)
    api_any = p._build_api_request(_request(function_call="any"), _model("claude-opus-5-5"))
    assert api_any["tool_choice"] == {"type": "auto"}
    api_named = p._build_api_request(_request(function_call={"name": "buscar_headlines"}), _model("claude-opus-5-5"))
    assert api_named["tool_choice"] == {"type": "auto"}
    api_none = p._build_api_request(_request(function_call="none"), _model("claude-opus-5-5"))
    assert api_none["tool_choice"] == {"type": "none"}


def test_claude5_thinking_is_adaptive_without_budget():
    api = AnthropicProvider(_CONFIG)._build_api_request(
        _request(thinking={"type": "enabled", "budget_tokens": 8000}), _model("claude-haiku-5-5")
    )
    assert api["extra_body"]["thinking"] == {"type": "adaptive"}
    assert "temperature" not in api


def test_effort_reaches_claude5_and_is_dropped_for_claude4():
    p = AnthropicProvider(_CONFIG)
    api5 = p._build_api_request(_request(output_config={"effort": "medium"}), _model("claude-sonnet-5-5"))
    assert api5["extra_body"]["output_config"] == {"effort": "medium"}
    api4 = p._build_api_request(_request(output_config={"effort": "medium"}), _model("claude-sonnet-4-6"))
    assert "output_config" not in api4.get("extra_body", {})
    # A structured-output format survives on 4.x; only effort is removed
    fmt = {"type": "json_schema", "schema": {"type": "object", "properties": {"a": {"type": "string"}}}}
    api4f = p._build_api_request(_request(output_config={"effort": "low", "format": fmt}), _model("claude-sonnet-4-6"))
    assert api4f["extra_body"]["output_config"] == {"format": fmt}


def test_claude4_behaviour_unchanged():
    p = AnthropicProvider(_CONFIG)
    api = p._build_api_request(_request(function_call="any"), _model("claude-sonnet-4-6"))
    assert api["temperature"] == 0.3
    assert api["tool_choice"] == {"type": "any"}
    api_t = p._build_api_request(_request(thinking={"type": "adaptive"}), _model("claude-sonnet-4-6"))
    assert api_t["extra_body"]["thinking"]["type"] == "enabled"
    assert api_t["temperature"] == 1


def test_model_cache_read_rate_overrides_default():
    # Opus 5.5: $4/M input, cache reads $0.20/M (0.05x), not the generic 0.1x.
    cost = compute_token_cost(
        input_per_1k=0.004,
        output_per_1k=0.02,
        input_tokens=0,
        output_tokens=0,
        cache_read_tokens=1_000_000,
        provider="anthropic",
        cache_read_per_1k=0.0002,
    )
    assert abs(cost - 0.20) < 1e-9
    default = compute_token_cost(
        input_per_1k=0.004, output_per_1k=0.02, input_tokens=0, output_tokens=0,
        cache_read_tokens=1_000_000, provider="anthropic",
    )
    assert abs(default - 0.40) < 1e-9
