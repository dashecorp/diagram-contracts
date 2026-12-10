#!/usr/bin/env node
// Patches @quartz-community/graph 1.0.3 after npm ci (kit/site, B14, #84): section 4.3 and conditions 4 and 11 of the Quartz 5.1.0
// security review. As published, the graph loads d3@7 and pixi.js@8 from jsDelivr at floating versions with no
// integrity. Both dist files hold that script and are byte-identical; each gets the two URLs replaced by the vendored
// copies under the site's own path. Each URL must occur exactly once per file. The SHA-256 of each file is checked
// before (against pins.json once recorded) and printed after.
// Run: node kit/site/lib/patch-graph.mjs <quartz folder> <base path: "" at the host's root, or such as /brain>
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { pinProblems } from './prepare-quartz.mjs';

const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');

export function patchText(text, urls, basePath) {
  let out = text;
  for (const [from, file] of Object.entries(urls)) {
    const n = out.split(from).length - 1;
    if (n !== 1) throw new Error(`${from} occurs ${n} times, expected once`);
    out = out.replace(from, () => `${basePath}/static/vendor/${file}`);
  }
  if (/cdn\.jsdelivr\.net/.test(out)) throw new Error('a jsDelivr URL is left after the patch');
  return out;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [dir, basePath] = process.argv.slice(2);
  if (!dir || basePath === undefined || !/^(\/[a-z0-9-]+)*$/.test(basePath)) { console.error('Usage: node kit/site/lib/patch-graph.mjs <quartz folder> <"" or /base-path>'); process.exit(2); }
  const pins = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'pins.json'), 'utf8'));
  const g = pins.graph;
  try {
    const before = g.files.map((f) => readFileSync(join(dir, f)));
    const hashes = before.map(sha256);
    if (new Set(hashes).size !== 1) throw new Error(`the graph dist files differ: ${hashes.join(' ')}`);
    const missing = pinProblems(pins);
    if (missing.length) throw new Error(missing.join('; '));
    if (hashes[0] !== g.sha256Before) throw new Error(`graph dist SHA-256 ${hashes[0]}, pinned ${g.sha256Before}`);
    for (const [i, f] of g.files.entries()) {
      const patched = patchText(before[i].toString('utf8'), g.urls, basePath);
      writeFileSync(join(dir, f), patched);
      console.log(`patch-graph: ${f} ${hashes[i].slice(0, 16)}… -> ${sha256(Buffer.from(patched))}`);
    }
  } catch (e) { console.error(`patch-graph: ${e.message}`); process.exit(1); }
}
