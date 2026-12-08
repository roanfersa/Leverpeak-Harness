#!/usr/bin/env node
// Builds the private Leverpeak workflow templates.
//
// Reads flow specs from <private>/flows/*.flow.json, resolves includes in every
// string, and writes <private>/workflows/<name>.yaml for the orchestrator's
// template registry (JSON is valid YAML, so no YAML dependency is needed).
//
// Includes (resolved recursively, unknown ones fail the build):
//   {{prompt:file.md}}     <private>/flows/prompts/file.md
//   {{regra:KEY}}          <private>/knowledge/regras.json[KEY]
//   {{knowledge:file}}     <private>/knowledge/file
//   {{skill:file.md}}      <private>/skills/file.md without its frontmatter
//
// Usage: node scripts/leverpeak/build_flows.mjs [--private private]

import fs from "node:fs";
import path from "node:path";

const args = process.argv.slice(2);
const flag = (name, dflt) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : dflt;
};
const PRIVATE = path.resolve(flag("--private", "private"));
const FLOWS = path.join(PRIVATE, "flows");
const OUT = path.join(PRIVATE, "workflows");

const read = (p) => fs.readFileSync(p, "utf8");
let regras;
const regra = (key) => {
  regras ??= JSON.parse(read(path.join(PRIVATE, "knowledge", "regras.json")));
  if (!(key in regras) || key === "fonte") throw new Error(`unknown regra: ${key}`);
  return regras[key];
};
const stripFrontmatter = (s) => s.replace(/^---\n[\s\S]*?\n---\n/, "");

const INCLUDE = /\{\{(prompt|regra|knowledge|skill):([^}]+)\}\}/g;

function resolve(text, depth = 0) {
  if (depth > 5) throw new Error("include depth exceeded");
  return text.replace(INCLUDE, (_, kind, ref) => {
    ref = ref.trim();
    if (ref.includes("..")) throw new Error(`bad include path: ${ref}`);
    let body;
    if (kind === "prompt") body = read(path.join(FLOWS, "prompts", ref));
    else if (kind === "regra") body = regra(ref);
    else if (kind === "knowledge") body = read(path.join(PRIVATE, "knowledge", ref));
    else body = stripFrontmatter(read(path.join(PRIVATE, "skills", ref)));
    return resolve(body.trim(), depth + 1);
  });
}

function walk(v) {
  if (typeof v === "string") return resolve(v);
  if (Array.isArray(v)) return v.map(walk);
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]));
  return v;
}

function check(tpl, file) {
  if (!tpl.name || !Array.isArray(tpl.nodes) || !tpl.nodes.length) throw new Error(`${file}: name and nodes are required`);
  const ids = new Set();
  for (const n of tpl.nodes) {
    if (!n.id || ids.has(n.id)) throw new Error(`${file}: missing or duplicate node id ${n.id}`);
    ids.add(n.id);
    for (const d of n.depends_on ?? []) if (!ids.has(d)) throw new Error(`${file}: ${n.id} depends on ${d}, which must come earlier`);
    const md = n.metadata ?? {};
    if (!md.role || !md.system_prompt || !md.prompt_template) throw new Error(`${file}: node ${n.id} needs metadata.role, system_prompt and prompt_template`);
    for (const m of md.prompt_template.matchAll(/\{([a-z_]+)_results\}/g)) {
      if (!ids.has(m[1]) || m[1] === n.id) throw new Error(`${file}: node ${n.id} uses {${m[1]}_results} from a node that does not run before it`);
    }
  }
  checkPlanned(tpl, file);
  const leftover = JSON.stringify(tpl).match(/\{\{[^}]*\}\}/);
  if (leftover) throw new Error(`${file}: unresolved include ${leftover[0]}`);
}

// Planned flows: a first node with metadata.planner picks optional nodes and
// repeat counts at run time (see template_planned.go). Every {placeholder} in
// a prompt_template must be something the run will actually fill.
function checkPlanned(tpl, file) {
  const planners = tpl.nodes.filter((n) => n.metadata.planner);
  const planned = planners.length > 0;
  if (!planned) {
    for (const n of tpl.nodes) {
      if (n.metadata.optional || n.metadata.repeat) throw new Error(`${file}: ${n.id} uses optional/repeat without a planner node`);
    }
    return;
  }
  if (planners.length > 1 || tpl.nodes[0] !== planners[0]) throw new Error(`${file}: the planner must be the single first node`);
  const p = planners[0];
  if (p.depends_on?.length || p.metadata.optional || p.metadata.repeat) throw new Error(`${file}: the planner cannot depend, be optional or repeat`);
  const known = new Set([...(tpl.metadata?.entradas ?? []), ...(p.metadata.plan_context_keys ?? [])]);
  for (const n of tpl.nodes) {
    const r = n.metadata.repeat;
    const vars = new Set();
    if (r) {
      if (!Number.isInteger(r.max) || r.max < 1 || r.max > 8) throw new Error(`${file}: ${n.id} repeat.max must be 1..8`);
      if (!Array.isArray(r.default) || r.default.length > r.max) throw new Error(`${file}: ${n.id} repeat.default must be a list of at most max items`);
      for (const v of r.vars ?? []) vars.add(v);
      for (const d of r.default) for (const k of Object.keys(d)) if (!vars.has(k)) throw new Error(`${file}: ${n.id} default uses ${k}, not in repeat.vars`);
      vars.add("indice").add("total");
    }
    for (const m of n.metadata.prompt_template.matchAll(/\{([a-z_]+)\}/g)) {
      const key = m[1];
      if (key.endsWith("_results") || known.has(key) || vars.has(key)) continue;
      throw new Error(`${file}: ${n.id} uses {${key}}, which nothing fills`);
    }
  }
}

fs.mkdirSync(OUT, { recursive: true });
const specs = fs.readdirSync(FLOWS).filter((f) => f.endsWith(".flow.json")).sort();
if (!specs.length) throw new Error(`no *.flow.json in ${FLOWS}`);
for (const f of specs) {
  const tpl = walk(JSON.parse(read(path.join(FLOWS, f))));
  check(tpl, f);
  const out = path.join(OUT, `${tpl.name}.yaml`);
  fs.writeFileSync(out, `# Generated by scripts/leverpeak/build_flows.mjs from flows/${f}. Do not edit.\n${JSON.stringify(tpl, null, 2)}\n`);
  const chars = tpl.nodes.reduce((s, n) => s + n.metadata.system_prompt.length, 0);
  console.log(`${tpl.name}: ${tpl.nodes.length} nodes, ${chars} prompt chars -> ${path.relative(process.cwd(), out)}`);
}
