"""Leverpeak agents write their final answer from the full method text.

The interpretation pass used to cut every non-web tool result to 1,500
characters, so cards, maps and headline references reached the final answer
truncated, under an English "answer ONLY from the tool results" instruction.
"""

from llm_service.api.agent import KNOWLEDGE_TOOLS, aggregate_tool_results
from llm_service.roles.presets import LEVERPEAK_INTERPRETATION_PROMPT, get_role_preset


def test_knowledge_tool_output_is_kept():
    card = "x" * 9000
    out = aggregate_tool_results([{"tool": "lp_consultar_metodo", "success": True, "output": {"card": card}}])
    assert card in out
    other = aggregate_tool_results([{"tool": "calculator", "success": True, "output": "y" * 9000}])
    assert len(other) < 2000, "other tools keep the short limit"


def test_every_lp_tool_is_a_knowledge_tool():
    from llm_service.roles.presets import LEVERPEAK_TOOL_NAMES

    assert set(LEVERPEAK_TOOL_NAMES) == KNOWLEDGE_TOOLS


def test_lp_roles_use_the_method_interpretation_prompt():
    for role in ["lp_estrategista", "lp_redator", "lp_critico", "lp_anatomista", "lp_editor"]:
        assert get_role_preset(role)["interpretation_prompt"] == LEVERPEAK_INTERPRETATION_PROMPT, role
    assert "SAÍDA" in LEVERPEAK_INTERPRETATION_PROMPT


def test_lp_roles_keep_the_answer_the_loop_ended_on():
    """The loop already sees the full method text: a second pass only rewrites
    the answer at double cost (and once cut the editor's package in half)."""
    for role in ["lp_estrategista", "lp_redator", "lp_critico", "lp_anatomista", "lp_editor"]:
        assert get_role_preset(role).get("final_from_loop") is True, role
    assert not get_role_preset("generalist").get("final_from_loop")
