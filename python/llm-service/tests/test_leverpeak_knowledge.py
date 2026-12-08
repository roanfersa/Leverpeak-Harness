"""Leverpeak knowledge tools over a tiny fixture pack (the real pack is private)."""

import json

import pytest

from llm_service.tools.builtin import leverpeak_knowledge as lk


def _write(d, name, obj):
    (d / name).write_text(obj if isinstance(obj, str) else json.dumps(obj, ensure_ascii=False), encoding="utf-8")


@pytest.fixture
def pack(tmp_path, monkeypatch):
    _write(tmp_path, "angulos.json", {"fonte": "x", "blocos": [
        {"title": "Dor", "cats": [
            {"n": 1, "name": "Medo da Perda", "como": "mostre o que já perde", "gatilho": "aversão à perda",
             "original": "Cada dia sem isso, você perde dinheiro", "vars": [{"name": "Perda Diária", "t": "Todo dia..."}]},
            {"n": 2, "name": "Inimigo Comum", "como": "aponte um culpado", "gatilho": "união", "original": "", "vars": []},
        ]},
        {"title": "Desejo", "cats": [{"n": 3, "name": "Status", "como": "mostre a posição", "gatilho": "", "original": "", "vars": []}]},
    ]})
    _write(tmp_path, "vieses.json", {"fonte": "x", "quadrantes": [
        {"title": "Preço", "desc": "", "cats": [{"n": 1, "name": "Ancoragem", "en": "Anchoring", "como": "número de referência antes do preço", "gatilho": "", "original": "", "vars": []}]},
    ]})
    _write(tmp_path, "headlines.json", {
        "fonte": "x",
        "formas": [{"id": "numero", "n": "O Número Na Frente", "p": "prova", "mv": ["abrir com cifra"], "ef": False}],
        "mecanismos": [{"id": "autoridade", "n": "Autoridade", "d": "", "nudge": False}],
        "warren": [{"id": "sonhos", "n": "Sonhos", "d": ""}],
        "leads": [{"id": "historia", "n": "História", "d": ""}],
        "tecnicas": {"tecs": [{"id": "fascinations", "n": "Fascinations", "d": "bullets"}], "formas": [{"id": "como", "n": "Como"}],
                     "items": [{"t": "Como dobrar a potência", "f": "como"}]},
        "fontes": [],
        "items": [
            {"t": "Perdi 23 kg sem largar o pão", "forma": "numero", "mecanismo": "prova", "secundarios": ["autoridade"],
             "autoria": "Fulano", "funcao": "venda", "lead": "promessa", "warren": "sonhos"},
            {"t": "Ele já fez 100MM vendendo nutra", "forma": "terceiro", "mecanismo": "autoridade", "secundarios": [],
             "autoria": "Beltrano", "funcao": "conteudo", "lead": "historia", "warren": "sonhos"},
        ],
    })
    _write(tmp_path, "titulos.json", {"fonte": "x",
        "moldes": {"fam": [["cr", "Consequência e Rótulo"]], "order": ["M01"],
                   "mol": {"M01": {"id": "M01", "fam": "cr", "name": "Reação Garantida", "f": "[Isso] faz [alvo] [reação]", "fn": "", "ex": []}}},
        "capas_schwartz": [{"grupo": "Topo", "desc": "", "cards": [{"name": "Mais Consciente", "sit": "conhece o produto", "faz": "oferta", "ex": ""}]}],
        "verbalizacao_schwartz": [{"grupo": "Intensificar", "obj": "", "cards": [["Medir o Tamanho", "Pôr número", "Perdi 23 kg"]]}],
    })
    _write(tmp_path, "mapas.json", {"fonte": "x", "blocos": [{"title": "Público", "g": "", "desc": ""}],
        "mapas": [{"id": "buscador", "b": 0, "name": "Buscador de Públicos", "what": "devolve públicos", "next": "", "metodo": "MÉTODO"}]})
    for name, key in (("mecanismos.json", "blocos"), ("ofertas.json", "blocos"), ("ferramentas.json", "blocos"), ("modelagem.json", "blocos")):
        _write(tmp_path, name, {"fonte": "x", key: [{"bloco": "B", "desc": "", "cards": [{"id": "c1", "name": "Card Um", "tese": "tese"}]}]})
    _write(tmp_path, "producao.json", {"fonte": "x",
        "pecas": {"imagem": {"name": "Anúncio de Imagem", "spec": "só texto da imagem", "out": ""}},
        "manual": [], "corpos": [["PASTOR", [["Problema", "dor"]], "carta em miniatura"]],
        "aida": {"etapas": {"1": "Atenção"}, "tecnicas": [{"stage": 1, "code": "1.1", "name": "Ganho", "techs": [[1, "Prometa o Resultado", "como", "cuidado"]]}],
                 "etica": {}, "matriz": []},
        "pessoas": {}, "duracoes": {}, "email_tamanho": ""})
    _write(tmp_path, "regras.json", {"fonte": "x", "ANTI_IA": "sem travessão", "MOTOR": "motor"})
    _write(tmp_path, "frameworks.md", "# One Belief\n")
    monkeypatch.setenv("LEVERPEAK_KNOWLEDGE_DIR", str(tmp_path))
    lk._cache.clear()
    return tmp_path


async def _run(cls, **kw):
    res = await cls().execute(**kw)
    assert res.success, res.error
    return res.output


def test_all_tools_hidden_from_public_gateway():
    for cls in lk.LEVERPEAK_TOOLS:
        assert cls().metadata.dangerous is True
        assert cls().metadata.name.startswith("lp_")


@pytest.mark.asyncio
async def test_angulos_ranked_by_query(pack):
    out = await _run(lk.LeverpeakAngulosTool, query="perda dinheiro", limite=1)
    assert out["angulos"][0]["name"] == "Medo da Perda"
    assert out["angulos"][0]["bloco"] == "Dor"
    out = await _run(lk.LeverpeakAngulosTool, bloco="Desejo")
    assert [a["name"] for a in out["angulos"]] == ["Status"]


@pytest.mark.asyncio
async def test_vieses(pack):
    out = await _run(lk.LeverpeakViesesTool, query="preço referência")
    assert out["vieses"][0]["name"] == "Ancoragem"


@pytest.mark.asyncio
async def test_headlines_filters_hide_author(pack):
    out = await _run(lk.LeverpeakHeadlinesTool, mecanismo="autoridade")
    assert out["total_filtrado"] == 2  # principal or secundário
    assert all("autoria" not in h for h in out["headlines"])
    out = await _run(lk.LeverpeakHeadlinesTool, forma="numero", query="kg")
    assert out["headlines"][0]["t"].startswith("Perdi 23 kg")
    tax = await _run(lk.LeverpeakHeadlinesTool, listar="taxonomia")
    assert tax["formas"][0]["id"] == "numero"
    assert tax["funcoes"] == ["conteudo", "venda"]
    forma = await _run(lk.LeverpeakHeadlinesTool, listar="forma", id="numero")
    assert forma["forma"]["mv"] == ["abrir com cifra"]


@pytest.mark.asyncio
async def test_titulos(pack):
    out = await _run(lk.LeverpeakTitulosTool)
    assert out["moldes"][0]["familia"] == "Consequência e Rótulo"
    out = await _run(lk.LeverpeakTitulosTool, tipo="capas", query="conhece produto")
    assert out["capas"][0]["name"] == "Mais Consciente"
    out = await _run(lk.LeverpeakTitulosTool, tipo="verbalizacao")
    assert out["verbalizacao"][0]["name"] == "Medir o Tamanho"


@pytest.mark.asyncio
async def test_metodo_topics(pack):
    assert (await _run(lk.LeverpeakMetodoTool, tema="mapa", id="buscador"))["mapa"]["metodo"] == "MÉTODO"
    assert (await _run(lk.LeverpeakMetodoTool, tema="mapa"))["mapas"][0]["id"] == "buscador"
    assert (await _run(lk.LeverpeakMetodoTool, tema="regra"))["regras"] == ["ANTI_IA", "MOTOR"]
    assert (await _run(lk.LeverpeakMetodoTool, tema="regra", id="anti_ia"))["ANTI_IA"] == "sem travessão"
    assert (await _run(lk.LeverpeakMetodoTool, tema="peca", id="imagem"))["peca"]["name"] == "Anúncio de Imagem"
    assert (await _run(lk.LeverpeakMetodoTool, tema="corpos"))["corpos"][0]["nome"] == "PASTOR"
    assert (await _run(lk.LeverpeakMetodoTool, tema="aida", query="resultado"))["tecnicas"][0]["nome"] == "Prometa o Resultado"
    assert (await _run(lk.LeverpeakMetodoTool, tema="mecanismo", query="tese"))["cards"][0]["name"] == "Card Um"
    assert (await _run(lk.LeverpeakMetodoTool, tema="tecnica_headline", id="fascinations"))["exemplos"][0]["forma"] == "como"
    assert "One Belief" in (await _run(lk.LeverpeakMetodoTool, tema="frameworks"))["frameworks"]


@pytest.mark.asyncio
async def test_errors_are_soft(pack, monkeypatch):
    res = await lk.LeverpeakMetodoTool().execute(tema="regra", id="nao-existe")
    assert not res.success and "Regra desconhecida" in res.error
    monkeypatch.setenv("LEVERPEAK_KNOWLEDGE_DIR", str(pack / "missing"))
    res = await lk.LeverpeakAngulosTool().execute(query="x")
    assert not res.success and "indisponível" in res.error
