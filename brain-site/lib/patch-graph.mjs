#!/usr/bin/env node
// Patches @quartz-community/graph 1.0.3 after npm ci: section 4.3 and conditions 4 and 11 of the Quartz 5.1.0
// security review. As published, the graph loads d3@7 and pixi.js@8 from jsDelivr at floating versions with no
// integrity. Both dist files hold that script and are byte-identical; each gets the two URLs replaced by the vendored
// copies under the site's own path. Each URL must occur exactly once per file. The SHA-256 of each file is checked
// before (against pins.json once recorded) and printed after. Then the search's two files (patch-search.mjs).
// Run: node kit/site/lib/patch-graph.mjs <quartz folder> <base path: "" at the host's root, or such as /brain>
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { pinProblems } from './prepare-quartz.mjs';
import { patchSearchText } from './patch-search.mjs';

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
  const steps = [
    ['graph', pins.graph, (text) => patchText(text, pins.graph.urls, basePath)],
    ['search', pins.search, patchSearchText],
  ];
  try {
    const missing = pinProblems(pins);
    if (missing.length) throw new Error(missing.join('; '));
    // Every file is read, checked and patched in memory before the first one is written.
    const writes = [];
    for (const [name, pin, patch] of steps) {
      for (const f of pin.files) {
        const before = readFileSync(join(dir, f));
        const hash = sha256(before);
        if (hash !== pin.sha256Before) throw new Error(`${name} dist ${f} has SHA-256 ${hash}, pinned ${pin.sha256Before}`);
        writes.push([name, f, hash, patch(before.toString('utf8'))]);
      }
    }
    for (const [name, f, hash, text] of writes) {
      writeFileSync(join(dir, f), text);
      console.log(`patch-${name}: ${f} ${hash.slice(0, 16)}… -> ${sha256(Buffer.from(text))}`);
    }
  } catch (e) { console.error(`patch-graph: ${e.message}`); process.exit(1); }
}
