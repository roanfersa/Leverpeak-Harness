#!/usr/bin/env node
// Builds the Leverpeak private knowledge pack from the author's own exports.
//
//   NODE_PATH=<dir containing acorn> node scripts/leverpeak/build_knowledge.mjs \
//     --copyboard "Copyboard de Resposta Direta.html" \
//     --myhead "My Head.html" \
//     --out private/knowledge
//
// The exports are read statically with acorn: their scripts are parsed, never run.
// The output goes to private/, which is gitignored. Nothing here holds the content itself.

import fs from "fs";
import path from "path";
import { createRequire } from "module";

const require = createRequire(import.meta.url);
let acorn;
try {
    acorn = require("acorn");
} catch {
    console.error("acorn not found: install it (npm i -g acorn) or point NODE_PATH at a node_modules that has it.");
    process.exit(1);
}

const args = Object.fromEntries(
    process.argv.slice(2).reduce((acc, cur, i, all) => (cur.startsWith("--") ? [...acc, [cur.slice(2), all[i + 1]]] : acc), []),
);
for (const k of ["copyboard", "myhead", "out"]) {
    if (!args[k]) {
        console.error(`missing --${k}`);
        process.exit(1);
    }
}

function scriptsOf(htmlPath) {
    const html = fs.readFileSync(htmlPath, "utf8");
    return [...html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
}

// ---- static literal extraction -------------------------------------------

function extractLiterals(code) {
    const ast = acorn.parse(code, { ecmaVersion: "latest", sourceType: "script", allowReturnOutsideFunction: true });
    const text = (n) => code.slice(n.start, n.end);
    const tpl = (n) =>
        n.quasis.map((q, i) => q.value.cooked + (i < n.expressions.length ? "${" + text(n.expressions[i]) + "}" : "")).join("");
    const templatesIn = (node) => {
        const found = [];
        (function walk(x) {
            if (!x || typeof x.type !== "string") return;
            if (x.type === "TemplateLiteral") {
                found.push(tpl(x));
                return;
            }
            for (const k in x) {
                const v = x[k];
                if (Array.isArray(v)) v.forEach(walk);
                else if (v && typeof v === "object" && v.type) walk(v);
            }
        })(node);
        return found;
    };
    const val = (n) => {
        switch (n.type) {
            case "Literal":
                return n.value;
            case "TemplateLiteral":
                return tpl(n);
            case "ArrayExpression":
                return n.elements.map((e) => (e ? val(e) : null));
            case "ObjectExpression": {
                const o = {};
                for (const p of n.properties) {
                    if (p.type !== "Property") continue;
                    const k = p.key.type === "Identifier" ? p.key.name : String(p.key.value ?? text(p.key));
                    o[k] = val(p.value);
                }
                return o;
            }
            case "ArrowFunctionExpression":
            case "FunctionExpression":
                return n.body.type === "TemplateLiteral" ? { template: tpl(n.body) } : { templates: templatesIn(n.body) };
            case "CallExpression":
                // e.g. [...].map(...): keep the literal array, drop the transform
                if (n.callee.type === "MemberExpression" && n.callee.object.type === "ArrayExpression") return val(n.callee.object);
                return { expr: text(n) };
            case "UnaryExpression":
                return n.operator === "-" && n.argument.type === "Literal" ? -n.argument.value : { expr: text(n) };
            default:
                return { expr: text(n) };
        }
    };
    const out = {};
    for (const st of ast.body) {
        if (st.type !== "VariableDeclaration") continue;
        for (const d of st.declarations) {
            if (d.id.type === "Identifier" && d.init && !(d.id.name in out)) out[d.id.name] = val(d.init);
        }
    }
    return out;
}

// ---- Copyboard --------------------------------------------------------------

const cb = extractLiterals(scriptsOf(args.copyboard).join("\n;\n"));
const need = ["ANG", "VIE", "MOL", "SCH", "VRB", "MEC", "MAPA", "MAPA_BLOCKS", "OFE", "BEN", "FORMATOS_LT", "FER", "MOD", "PECAS", "MANUAL", "CORPOS", "AIDA_FAM", "AIDA_ST"];
const missing = need.filter((k) => !(k in cb));
if (missing.length) {
    console.error("Copyboard export is missing:", missing.join(", "));
    process.exit(1);
}

const pick = (o, keys) => Object.fromEntries(keys.filter((k) => o[k] !== undefined).map((k) => [k, o[k]]));
const cardsOf = (blocks, keys) =>
    blocks.map((b) => ({ ...pick(b, ["bloco", "title", "fonte", "desc", "obj", "grupo"]), cards: (b.cards || []).map((c) => (Array.isArray(c) ? c : pick(c, keys))) }));

const pack = {
    "angulos.json": { fonte: "Copyboard", blocos: cb.ANG },
    "vieses.json": { fonte: "Copyboard", quadrantes: cb.VIE },
    "titulos.json": {
        fonte: "Copyboard",
        moldes: cb.MOL,
        capas_schwartz: cb.SCH,
        verbalizacao_schwartz: cb.VRB,
    },
    "mecanismos.json": {
        fonte: "Copyboard",
        blocos: cardsOf(cb.MEC, ["id", "name", "star", "what", "next", "title", "task", "ent", "fmt", "ex"]),
    },
    "mapas.json": {
        fonte: "Copyboard",
        blocos: cb.MAPA_BLOCKS,
        mapas: cb.MAPA.map((m) => ({ ...pick(m, ["id", "b", "name", "what", "next"]), metodo: m.build?.template ?? m.build?.templates ?? null })),
    },
    "ofertas.json": {
        fonte: "Copyboard",
        blocos: cardsOf(cb.OFE, ["id", "name", "star", "what", "next", "title", "task", "fmt", "ex"]),
        beneficios: cb.BEN,
        formatos: cb.FORMATOS_LT,
    },
    "ferramentas.json": { fonte: "Copyboard", blocos: cb.FER },
    "modelagem.json": { fonte: "Copyboard", blocos: cb.MOD, forma: cb.FORMA_MOD ?? null },
    "producao.json": {
        fonte: "Copyboard",
        pecas: cb.PECAS,
        manual: cb.MANUAL,
        corpos: cb.CORPOS,
        aida: { etapas: cb.AIDA_ST, tecnicas: cb.AIDA_FAM, etica: cb.AIDA_ETICA ?? null, matriz: cb.AIDA_MATRIZ ?? null },
        pessoas: cb.PESSOAS ?? null,
        duracoes: cb.DURS ?? null,
        email_tamanho: cb.EMAIL_TAM ?? null,
    },
    "regras.json": {
        fonte: "Copyboard",
        ...pick(cb, [
            "MOTOR", "QUALIDADE", "ANTI_IA", "COMO_RESPONDER", "DISCURSO", "GRAMATICA", "TESTE_HL", "SAIDA_HL",
            "PROVAS_RAC", "PROVAS_TER", "PROVAS_DEM", "PRINCIPIOS_PROVA", "ESTILO_MEC", "LASTRO_MEC", "LISTA_MEC", "TEXTO_MEC",
            "PAPEL", "PAPEL_MEC", "PAPEL_MOD", "PAPEL_FER", "PAPEL_OF",
        ]),
    },
};

// ---- My Head ----------------------------------------------------------------

const mhScripts = scriptsOf(args.myhead);
const mhData = mhScripts.map((s) => s.trim()).find((s) => s.startsWith("{") && s.includes('"items"'));
if (!mhData) {
    console.error("My Head export: data block not found");
    process.exit(1);
}
const mh = JSON.parse(mhData);
const stripTags = (s) => String(s).replace(/<[^>]+>/g, "");
pack["headlines.json"] = {
    fonte: "My Head",
    formas: mh.formas,
    mecanismos: mh.mecs,
    warren: mh.warren,
    leads: mh.leads,
    tecnicas: mh.tec,
    fontes: mh.fontes,
    items: mh.items.map((it) => ({
        t: stripTags(it.t),
        forma: it.f,
        forma2: it.f2 || undefined,
        mecanismo: it.p,
        secundarios: it.s,
        autoria: it.o,
        funcao: it.fn,
        lead: it.l,
        warren: it.w,
        tecnica: it.tec,
    })),
};

// ---- write ------------------------------------------------------------------

fs.mkdirSync(args.out, { recursive: true });
const counts = {};
for (const [file, data] of Object.entries(pack)) {
    fs.writeFileSync(path.join(args.out, file), JSON.stringify(data, null, 1));
    counts[file] = fs.statSync(path.join(args.out, file)).size;
}
fs.writeFileSync(
    path.join(args.out, "manifest.json"),
    JSON.stringify({ built_at: new Date().toISOString(), files: counts, headlines: mh.items.length }, null, 1),
);
console.log(JSON.stringify(counts, null, 1));
