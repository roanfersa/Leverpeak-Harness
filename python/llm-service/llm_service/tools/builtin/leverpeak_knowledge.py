"""
Leverpeak knowledge tools.

Read-only lookups over the private knowledge pack built by
scripts/leverpeak/build_knowledge.mjs (angles, biases, headline swipe file,
title molds, method maps, production specs, writing rules).

The pack lives outside the public repository (LEVERPEAK_KNOWLEDGE_DIR,
default /app/private/knowledge). Every tool here is marked dangerous=True so
the gateway's public tool list and direct-execute endpoint never expose it;
agents reach them only through role presets that list them explicitly.
"""

from __future__ import annotations

import json
import os
import re
import threading
import unicodedata
from typing import Any, Dict, Iterable, List, Optional, Tuple

from ..base import Tool, ToolMetadata, ToolParameter, ToolParameterType, ToolResult

DEFAULT_DIR = "/app/private/knowledge"

_cache: Dict[str, Tuple[float, Any]] = {}
_cache_lock = threading.Lock()


def knowledge_dir() -> str:
    return os.getenv("LEVERPEAK_KNOWLEDGE_DIR", DEFAULT_DIR)


def load(name: str) -> Any:
    """Load a pack file, cached until its mtime changes."""
    path = os.path.join(knowledge_dir(), name)
    mtime = os.path.getmtime(path)
    with _cache_lock:
        hit = _cache.get(path)
        if hit and hit[0] == mtime:
            return hit[1]
    with open(path, "r", encoding="utf-8") as fh:
        data = fh.read() if name.endswith(".md") else json.load(fh)
    with _cache_lock:
        _cache[path] = (mtime, data)
    return data


def _norm(text: str) -> str:
    text = unicodedata.normalize("NFKD", text or "")
    text = "".join(c for c in text if not unicodedata.combining(c))
    return text.lower()


_STOP = {
    "a", "o", "as", "os", "de", "da", "do", "das", "dos", "e", "em", "um", "uma",
    "para", "por", "com", "que", "no", "na", "nos", "nas", "se", "ao", "the", "of",
}


def _terms(query: Optional[str]) -> List[str]:
    return [t for t in re.findall(r"[a-z0-9]+", _norm(query or "")) if t not in _STOP and len(t) > 1]


def _flatten(obj: Any) -> str:
    if isinstance(obj, str):
        return obj
    if isinstance(obj, dict):
        return " ".join(_flatten(v) for v in obj.values())
    if isinstance(obj, (list, tuple)):
        return " ".join(_flatten(v) for v in obj)
    return ""


def _score(terms: List[str], haystack: str, title: str = "") -> int:
    if not terms:
        return 1
    h = _norm(haystack)
    t = _norm(title)
    s = 0
    for term in terms:
        if term in t:
            s += 3
        if term in h:
            s += 1
    return s


def rank(items: Iterable[Any], query: Optional[str], limit: int, title_key: str = "name") -> List[Any]:
    terms = _terms(query)
    scored = []
    for i, it in enumerate(items):
        title = it.get(title_key, "") if isinstance(it, dict) else ""
        sc = _score(terms, _flatten(it), title)
        if sc > 0:
            scored.append((-sc, i, it))
    scored.sort(key=lambda x: (x[0], x[1]))
    return [it for _, _, it in scored[: max(1, limit)]]


def _match(value: Optional[str], *candidates: Optional[str]) -> bool:
    if not value:
        return True
    v = _norm(value)
    return any(c and v in _norm(c) for c in candidates)


def _limit(kwargs: Dict[str, Any], default: int, hard_max: int) -> int:
    try:
        n = int(kwargs.get("limite") or default)
    except (TypeError, ValueError):
        n = default
    return max(1, min(n, hard_max))


class _KnowledgeTool(Tool):
    """Shared metadata for the Leverpeak lookups."""

    NAME = ""
    DESCRIPTION = ""

    def _get_metadata(self) -> ToolMetadata:
        return ToolMetadata(
            name=self.NAME,
            version="1.0.0",
            description=self.DESCRIPTION,
            category="knowledge",
            author="Leverpeak",
            requires_auth=False,
            timeout_seconds=10,
            memory_limit_mb=256,
            sandboxed=True,
            dangerous=True,  # hidden from the public gateway; preset-only
            cost_per_use=0.0,
        )

    async def _execute_impl(self, session_context: Optional[Dict] = None, **kwargs) -> ToolResult:
        try:
            out = self.run(**kwargs)
        except FileNotFoundError:
            return ToolResult(success=False, output=None, error="Base de conhecimento indisponível neste ambiente.")
        except ValueError as e:
            return ToolResult(success=False, output=None, error=str(e))
        return ToolResult(success=True, output=out)

    def run(self, **kwargs) -> Any:  # pragma: no cover - overridden
        raise NotImplementedError


def _p(name, typ, desc, required=False, default=None, enum=None, min_value=None, max_value=None):
    return ToolParameter(
        name=name, type=typ, description=desc, required=required, default=default,
        enum=enum, min_value=min_value, max_value=max_value,
    )


_S = ToolParameterType.STRING
_I = ToolParameterType.INTEGER


class LeverpeakAngulosTool(_KnowledgeTool):
    NAME = "lp_buscar_angulos"
    DESCRIPTION = (
        "Busca ângulos de copy (500, em 50 categorias): como aplicar, por que funciona, exemplo e variações "
        "com lacunas. Use para escolher por onde atacar a crença do público."
    )

    def _get_parameters(self) -> List[ToolParameter]:
        return [
            _p("query", _S, "Palavras-chave do desejo, dor ou objeção (ex.: 'perda tempo dinheiro')."),
            _p("bloco", _S, "Filtra pelo nome do bloco de ângulos, se souber."),
            _p("limite", _I, "Quantos ângulos devolver.", default=8, min_value=1, max_value=20),
        ]

    def run(self, **kw):
        data = load("angulos.json")
        items = []
        for b in data["blocos"]:
            if not _match(kw.get("bloco"), b.get("title")):
                continue
            for ang in b.get("cats", []):
                items.append({"bloco": b.get("title"), **ang})
        return {"angulos": rank(items, kw.get("query"), _limit(kw, 8, 20))}


class LeverpeakViesesTool(_KnowledgeTool):
    NAME = "lp_buscar_vieses"
    DESCRIPTION = (
        "Busca vieses cognitivos aplicados a copy (50, em 4 quadrantes): como usar, gatilho, exemplo e variações."
    )

    def _get_parameters(self) -> List[ToolParameter]:
        return [
            _p("query", _S, "Situação ou efeito desejado (ex.: 'preço parecer pequeno')."),
            _p("quadrante", _S, "Filtra pelo quadrante, se souber."),
            _p("limite", _I, "Quantos vieses devolver.", default=6, min_value=1, max_value=20),
        ]

    def run(self, **kw):
        data = load("vieses.json")
        items = []
        for q in data["quadrantes"]:
            if not _match(kw.get("quadrante"), q.get("title")):
                continue
            for cat in q.get("cats", []):
                items.append({"quadrante": q.get("title"), **cat})
        return {"vieses": rank(items, kw.get("query"), _limit(kw, 6, 20))}


class LeverpeakHeadlinesTool(_KnowledgeTool):
    NAME = "lp_buscar_headlines"
    DESCRIPTION = (
        "Consulta o arquivo de 4.750 headlines reais classificadas por forma, mecanismo psicológico, função, "
        "lead e nível de consciência (Warren). Com listar='taxonomia' devolve os ids válidos de cada filtro; "
        "com listar='forma' e id devolve os movimentos daquela forma."
    )

    def _get_parameters(self) -> List[ToolParameter]:
        return [
            _p("query", _S, "Palavras-chave do nicho, promessa ou assunto."),
            _p("forma", _S, "Id da forma (ver listar='taxonomia')."),
            _p("mecanismo", _S, "Id do mecanismo psicológico (principal ou secundário)."),
            _p("funcao", _S, "Função da peça (ex.: conteudo, venda)."),
            _p("lead", _S, "Tipo de lead (ex.: historia, promessa)."),
            _p("warren", _S, "Nível de consciência Warren (ex.: sonhos)."),
            _p("listar", _S, "Em vez de headlines: 'taxonomia' ou 'forma'.", enum=["taxonomia", "forma"]),
            _p("id", _S, "Id da forma quando listar='forma'."),
            _p("limite", _I, "Quantas headlines devolver.", default=15, min_value=1, max_value=40),
        ]

    def run(self, **kw):
        data = load("headlines.json")
        listar = kw.get("listar")
        if listar == "taxonomia":
            return {
                "formas": [{"id": f["id"], "nome": f["n"], "pilar": f.get("p")} for f in data["formas"]],
                "mecanismos": [{"id": m["id"], "nome": m["n"], "desc": m.get("d")} for m in data["mecanismos"]],
                "warren": data["warren"],
                "leads": data["leads"],
                "funcoes": sorted({i.get("funcao") for i in data["items"] if i.get("funcao")}),
            }
        if listar == "forma":
            fid = kw.get("id") or kw.get("forma")
            for f in data["formas"]:
                if f["id"] == fid:
                    return {"forma": f}
            raise ValueError(f"Forma desconhecida: {fid}")

        def ok(i):
            return (
                (not kw.get("forma") or i.get("forma") == kw["forma"])
                and (not kw.get("mecanismo") or kw["mecanismo"] in [i.get("mecanismo"), *(i.get("secundarios") or [])])
                and (not kw.get("funcao") or i.get("funcao") == kw["funcao"])
                and (not kw.get("lead") or i.get("lead") == kw["lead"])
                and (not kw.get("warren") or i.get("warren") == kw["warren"])
            )

        pool = [i for i in data["items"] if ok(i)]
        terms = _terms(kw.get("query"))
        if terms:
            pool = [i for i in pool if _score(terms, i.get("t", "")) > 0] or pool
            pool = rank(pool, kw.get("query"), len(pool), title_key="t")
        hits = pool[: _limit(kw, 15, 40)]
        return {"total_filtrado": len(pool), "headlines": [{k: v for k, v in i.items() if k != "autoria"} for i in hits]}


class LeverpeakTitulosTool(_KnowledgeTool):
    NAME = "lp_moldes_titulo"
    DESCRIPTION = (
        "Moldes de título com lacunas (82, por família), capas por nível de consciência de Schwartz e "
        "técnicas de verbalização. Use tipo='moldes', 'capas' ou 'verbalizacao'."
    )

    def _get_parameters(self) -> List[ToolParameter]:
        return [
            _p("tipo", _S, "O que consultar.", default="moldes", enum=["moldes", "capas", "verbalizacao"]),
            _p("query", _S, "Palavras-chave (efeito, reação, nível de consciência)."),
            _p("familia", _S, "Id ou nome da família de moldes."),
            _p("limite", _I, "Quantos itens devolver.", default=10, min_value=1, max_value=30),
        ]

    def run(self, **kw):
        data = load("titulos.json")
        tipo = kw.get("tipo") or "moldes"
        n = _limit(kw, 10, 30)
        if tipo == "capas":
            items = [{"grupo": g["grupo"], **c} for g in data["capas_schwartz"] for c in g["cards"]]
            return {"capas": rank(items, kw.get("query"), n)}
        if tipo == "verbalizacao":
            items = []
            for g in data["verbalizacao_schwartz"]:
                for c in g["cards"]:
                    card = c if isinstance(c, dict) else {"name": c[0], "como": c[1], "ex": c[2] if len(c) > 2 else ""}
                    items.append({"grupo": g["grupo"], "objetivo": g.get("obj"), **card})
            return {"verbalizacao": rank(items, kw.get("query"), n)}
        fams = {fid: fname for fid, fname in data["moldes"]["fam"]}
        fam = kw.get("familia")
        items = [
            {**m, "familia": fams.get(m.get("fam"), m.get("fam"))}
            for m in data["moldes"]["mol"].values()
            if not fam or _match(fam, m.get("fam"), fams.get(m.get("fam")))
        ]
        return {"familias": [{"id": k, "nome": v} for k, v in fams.items()], "moldes": rank(items, kw.get("query"), n)}


_METODO_TEMAS = [
    "mapa", "mecanismo", "oferta", "ferramenta", "modelagem", "peca", "aida", "corpos", "regra",
    "tecnica_headline", "frameworks",
]


class LeverpeakMetodoTool(_KnowledgeTool):
    NAME = "lp_consultar_metodo"
    DESCRIPTION = (
        "Consulta o método Leverpeak. temas: mapa (21 mapas de pesquisa e oferta), mecanismo (cards de "
        "mecanismo único), oferta, ferramenta, modelagem, peca (specs de imagem/video/email/legenda/minivsl), "
        "aida (201 técnicas), corpos (25 estruturas de corpo), regra (motor, qualidade, anti-IA, provas), "
        "tecnica_headline (fascinations e afins), frameworks (One Belief e Marketing é Magia). "
        "Sem id devolve o índice do tema."
    )

    def _get_parameters(self) -> List[ToolParameter]:
        return [
            _p("tema", _S, "Tema a consultar.", required=True, enum=_METODO_TEMAS),
            _p("id", _S, "Id ou nome do item dentro do tema (ex.: 'buscador', 'imagem', 'ANTI_IA')."),
            _p("query", _S, "Palavras-chave para filtrar o índice."),
            _p("limite", _I, "Itens por resposta.", default=8, min_value=1, max_value=30),
        ]

    def run(self, **kw):
        tema = kw.get("tema")
        if tema not in _METODO_TEMAS:
            raise ValueError(f"Tema inválido: {tema}")
        item_id = kw.get("id")
        q = kw.get("query")
        n = _limit(kw, 8, 30)

        if tema == "frameworks":
            return {"frameworks": load("frameworks.md")}

        if tema == "regra":
            data = {k: v for k, v in load("regras.json").items() if k != "fonte"}
            if item_id:
                key = next((k for k in data if _norm(k) == _norm(item_id)), None)
                if not key:
                    raise ValueError(f"Regra desconhecida: {item_id}. Opções: {', '.join(data)}")
                return {key: data[key]}
            return {"regras": list(data)}

        if tema == "mapa":
            data = load("mapas.json")
            if item_id:
                for m in data["mapas"]:
                    if _norm(m["id"]) == _norm(item_id) or _norm(m["name"]) == _norm(item_id):
                        bloco = data["blocos"][m["b"]] if isinstance(m.get("b"), int) and m["b"] < len(data["blocos"]) else None
                        return {"mapa": m, "bloco": bloco}
                raise ValueError(f"Mapa desconhecido: {item_id}")
            idx = [{"id": m["id"], "nome": m["name"], "o_que": m["what"], "depois": m.get("next")} for m in data["mapas"]]
            return {"blocos": data["blocos"], "mapas": rank(idx, q, n, "nome") if q else idx}

        if tema in ("mecanismo", "oferta", "ferramenta", "modelagem"):
            fname = {"mecanismo": "mecanismos", "oferta": "ofertas", "ferramenta": "ferramentas", "modelagem": "modelagem"}[tema]
            data = load(f"{fname}.json")
            cards = [{"bloco": b.get("bloco") or b.get("title"), **c} for b in data["blocos"] for c in b.get("cards", []) if isinstance(c, dict)]
            if item_id:
                cards = [c for c in cards if _match(item_id, c.get("id"), c.get("name"))]
            extra = {k: v for k, v in data.items() if k not in ("fonte", "blocos")}
            return {"cards": rank(cards, q, n), **({"extra": extra} if extra and not item_id else {})}

        prod = load("producao.json")
        if tema == "peca":
            if item_id:
                if item_id not in prod["pecas"]:
                    raise ValueError(f"Peça desconhecida: {item_id}. Opções: {', '.join(prod['pecas'])}")
                return {"peca": prod["pecas"][item_id], "manual": prod.get("manual"), "pessoas": prod.get("pessoas"),
                        "duracoes": prod.get("duracoes"), "email_tamanho": prod.get("email_tamanho")}
            return {"pecas": {k: v.get("name") for k, v in prod["pecas"].items()}}
        if tema == "corpos":
            corpos = [{"nome": c[0], "estrutura": c[1], "quando": c[2] if len(c) > 2 else ""} for c in prod["corpos"]]
            return {"corpos": rank(corpos, q or item_id, n, "nome")}
        if tema == "aida":
            aida = prod["aida"]
            techs = []
            for t in aida["tecnicas"]:
                for row in t.get("techs", []):
                    techs.append({"etapa": t.get("stage"), "codigo": t.get("code"), "grupo": t.get("name"),
                                  "n": row[0], "nome": row[1], "como": row[2] if len(row) > 2 else "",
                                  "cuidado": row[3] if len(row) > 3 else ""})
            if not q and not item_id:
                return {"etapas": aida["etapas"], "etica": aida.get("etica"),
                        "grupos": sorted({(t["codigo"], t["grupo"]) for t in techs})}
            return {"tecnicas": rank(techs, q or item_id, n, "nome")}

        # tecnica_headline
        tec = load("headlines.json")["tecnicas"]
        if item_id:
            for t in tec.get("tecs", []):
                if _norm(t.get("id", "")) == _norm(item_id):
                    exemplos = [{"t": i.get("t"), "forma": i.get("f")} for i in tec.get("items", []) if i.get("tec") in (None, t["id"])]
                    return {"tecnica": t, "formas": tec.get("formas", []), "exemplos": rank(exemplos, q, n, "t")}
            raise ValueError(f"Técnica desconhecida: {item_id}")
        return {"tecnicas": [{"id": t["id"], "nome": t.get("n"), "desc": t.get("d")} for t in tec.get("tecs", [])]}


LEVERPEAK_TOOLS = [
    LeverpeakAngulosTool,
    LeverpeakViesesTool,
    LeverpeakHeadlinesTool,
    LeverpeakTitulosTool,
    LeverpeakMetodoTool,
]
