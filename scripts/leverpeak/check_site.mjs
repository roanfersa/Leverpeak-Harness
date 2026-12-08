#!/usr/bin/env node
// Scan a built site folder before it goes public. Fails (exit 1) when a file
// carries a prompt marker or repeats, verbatim, a line of 70+ characters from
// private/ (prompts and knowledge; recorded runs excluded), or when the console
// routes are still present.
//
//   node scripts/leverpeak/check_site.mjs desktop/out
import fs from "node:fs";
import path from "node:path";

const outDir = path.resolve(process.argv[2] || "desktop/out");
const privateDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../../private");
const FORBIDDEN = /system_prompt|prompt_template|\{\{prompt:|\{\{knowledge:|\{\{regra:|\{\{skill:/;
const TEXT = /\.(html|txt|js|json|css|map|xml|svg)$/;
const CONSOLE_ROUTES = ["agents", "run-detail", "schedules", "settings", "skills", "login", "register"];

function walk(dir, pick, acc = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, pick, acc);
    else if (pick(p)) acc.push(p);
  }
  return acc;
}

const secretLines = new Set();
if (fs.existsSync(privateDir)) {
  const files = walk(privateDir, (p) => /\.(md|txt|json|ya?ml)$/.test(p) && !p.split(path.sep).includes("runs"));
  for (const f of files) {
    for (const raw of fs.readFileSync(f, "utf8").split("\n")) {
      const line = raw.trim();
      if (line.length >= 70) secretLines.add(line);
    }
  }
} else {
  console.warn("private/ not found: only the marker check runs");
}

const problems = [];
for (const r of CONSOLE_ROUTES) {
  if (fs.existsSync(path.join(outDir, r))) problems.push(`console route still in the build: /${r}/`);
}
const files = walk(outDir, (p) => TEXT.test(p));
for (const f of files) {
  const rel = path.relative(outDir, f);
  const text = fs.readFileSync(f, "utf8");
  if (FORBIDDEN.test(text)) problems.push(`${rel}: prompt marker`);
  const haystack = text.replace(/\\n/g, "\n").replace(/\\"/g, '"');
  for (const line of secretLines) {
    if (haystack.includes(line)) {
      problems.push(`${rel}: repeats a private line ("${line.slice(0, 40)}...")`);
      break;
    }
  }
}

if (problems.length) {
  console.error(`site check failed:\n  ${problems.join("\n  ")}`);
  process.exit(1);
}
console.log(`site check ok: ${files.length} files, ${secretLines.size} private lines compared`);
