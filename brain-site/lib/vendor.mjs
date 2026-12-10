#!/usr/bin/env node
// Vendors d3 7.9.0 and pixi.js 8.22.0 for the graph (kit/site, B14, #84): section 4.4 and conditions 4 and 12 of the Quartz 5.1.0
// security review. For each package it downloads the npm tarball, checks its sha512 against the pin, extracts only the
// named files, and checks their size and SHA-256. Then it writes into quartz/static/vendor/:
//   - d3-7.9.0.min.js;
//   - pixi-8.22.0-csp.min.js: pixi.min.js, a newline, then pixi's unsafe-eval package, so PixiJS runs without
//     'unsafe-eval' in the page policy and loads in one request after the global PIXI exists;
//   - each library's LICENSE.
// The trailing sourceMappingURL comment is removed from each script, so nothing asks for a missing map.
// A manifest with the SHA-256 of every served file goes to <manifest>; the output gate uses it to exempt pixi's
// unused transcoder URLs inside that exact file (condition 12).
// Run: node kit/site/lib/vendor.mjs <quartz folder> <manifest path>
import { readFileSync, writeFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const hash = (alg, buf, enc = 'hex') => createHash(alg).update(buf).digest(enc);
export const stripSourceMap = (text) => text.replace(/(?:^|\n)\/\/# sourceMappingURL=\S*\s*$/, '\n');

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [dir, manifestPath] = process.argv.slice(2);
  if (!dir || !manifestPath) { console.error('Usage: node kit/site/lib/vendor.mjs <quartz folder> <manifest path>'); process.exit(2); }
  const pins = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'pins.json'), 'utf8'));
  const tmp = mkdtempSync(join(tmpdir(), 'brain-vendor-'));
  try {
    const got = {};
    for (const v of pins.vendor) {
      const res = await fetch(v.tarball);
      if (!res.ok) throw new Error(`${v.tarball}: HTTP ${res.status}`);
      const tgz = Buffer.from(await res.arrayBuffer());
      const integrity = `sha512-${hash('sha512', tgz, 'base64')}`;
      if (integrity !== v.integrity) throw new Error(`${v.package}@${v.version}: tarball integrity ${integrity}, pinned ${v.integrity}`);
      const into = join(tmp, v.package);
      mkdirSync(into, { recursive: true });
      writeFileSync(join(into, 'pkg.tgz'), tgz);
      execFileSync('tar', ['-xzf', join(into, 'pkg.tgz'), '-C', into, '--no-same-owner', ...Object.keys(v.files)]);
      for (const [member, want] of Object.entries(v.files)) {
        const buf = readFileSync(join(into, ...member.split('/')));
        if (buf.length !== want.bytes) throw new Error(`${v.package} ${member}: ${buf.length} bytes, pinned ${want.bytes}`);
        if (want.sha256 && hash('sha256', buf) !== want.sha256) throw new Error(`${v.package} ${member}: SHA-256 ${hash('sha256', buf)}, pinned ${want.sha256}`);
        got[`${member}@${v.package}`] = buf;
        got[member] ??= buf;
      }
      console.log(`vendor: ${v.package}@${v.version} tarball matches its pinned sha512; ${Object.keys(v.files).length} file(s) match`);
    }
    const out = join(dir, 'quartz', 'static', 'vendor');
    mkdirSync(out, { recursive: true });
    const manifest = {};
    for (const [name, parts] of Object.entries(pins.served)) {
      const isScript = name.endsWith('.js');
      const body = parts.map((p) => {
        const buf = got[p];
        if (!buf) throw new Error(`served file ${name} names ${p}, which no pinned package provides`);
        return isScript ? stripSourceMap(buf.toString('utf8')) : buf.toString('utf8');
      }).join('\n');
      writeFileSync(join(out, name), body);
      manifest[`static/vendor/${name}`] = hash('sha256', Buffer.from(body));
    }
    mkdirSync(dirname(resolve(manifestPath)), { recursive: true });
    writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n');
    for (const [k, h] of Object.entries(manifest)) console.log(`vendor: ${k} ${h}`);
  } catch (e) { console.error(`vendor: ${e.message}`); process.exitCode = 1; }
  finally { rmSync(tmp, { recursive: true, force: true }); }
}
