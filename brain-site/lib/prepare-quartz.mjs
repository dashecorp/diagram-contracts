#!/usr/bin/env node
// Prepares the Quartz tree for the brain site, before npm ci: conditions 1, 3 and 5 of the Quartz 5.1.0
// security review.
//   - The tree is the pinned commit: HEAD and its tree hash are checked against kit/site/pins.json.
//   - The cdnjs preconnect line in quartz/components/Head.tsx and quartz/static/giscus/ are deleted.
//   - The pinned custom stylesheet replaces Quartz's supported styling hook, and the local fonts are staged.
//   - quartz.config.yaml is written from the kit's, with the site's own title and base URL from its site.json
//     (siteConfig): the only two values a wall sets. Everything else stays the kit's, which the config gate checks.
// Run: node kit/site/lib/prepare-quartz.mjs <quartz folder>
import { readFileSync, writeFileSync, mkdirSync, rmSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');
const CUSTOM_STYLE = 'quartz/styles/custom.scss';
const FONTS = ['inter-latin.woff2', 'jetbrains-mono-latin.woff2', 'Inter-OFL.txt', 'JetBrainsMono-OFL.txt'];

// A site's base URL: its own host, and an optional path of plain segments ("site.pages.dev", "host.example/brain").
export const BASE_URL_RE = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+(\/[a-z0-9-]+)*$/;

// The kit's configuration with the site's title and base URL; nothing else from the site.
export function siteConfig(config, site) {
  if (typeof site?.title !== 'string' || !site.title.trim() || /[\r\n<>]/.test(site.title)) throw new Error('site.json: title is one line of text');
  if (typeof site?.baseUrl !== 'string' || !BASE_URL_RE.test(site.baseUrl)) throw new Error('site.json: baseUrl is the site\'s own host, with an optional path, such as name.pages.dev');
  const out = structuredClone(config);
  out.configuration.pageTitle = site.title.trim();
  out.configuration.baseUrl = site.baseUrl;
  return out;
}

// The base path a site is served under: the path part of its base URL, or "" at the host's root.
export const basePathOf = (baseUrl) => (baseUrl.includes('/') ? baseUrl.slice(baseUrl.indexOf('/')) : '');

// The lines a build writes to $GITHUB_ENV: BASE_URL, SITE_HOST and BASE_PATH, only after the base URL matches
// BASE_URL_RE, so no newline or "=" can add a variable.
export function siteEnv(site) {
  if (typeof site?.baseUrl !== 'string' || !BASE_URL_RE.test(site.baseUrl)) throw new Error('site.json: baseUrl is the site\'s own host, with an optional path, such as name.pages.dev');
  const path = basePathOf(site.baseUrl);
  return `BASE_URL=${site.baseUrl}\nSITE_HOST=${site.baseUrl.slice(0, site.baseUrl.length - path.length)}\nBASE_PATH=${path}\n`;
}

// A missing pin stops the build. The build never records pins.
export function pinProblems(pins) {
  const problems = [];
  if (!/^[0-9a-f]{40}$/.test(String(pins?.quartz?.commit))) problems.push('pins.json has no Quartz commit');
  if (!/^[0-9a-f]{40}$/.test(String(pins?.quartz?.tree))) problems.push('pins.json has no Quartz tree hash');
  for (const key of ['sha256Before', 'sha256After']) {
    if (!/^[0-9a-f]{64}$/.test(String(pins?.quartz?.customStyle?.[key]))) problems.push(`pins.json has no Quartz customStyle ${key}`);
  }
  if (!/^[0-9a-f]{64}$/.test(String(pins?.graph?.sha256Before))) problems.push('pins.json has no graph sha256Before');
  if (!/^[0-9a-f]{64}$/.test(String(pins?.search?.sha256Before))) problems.push('pins.json has no search sha256Before');
  for (const name of ['graph', 'search']) if (!Array.isArray(pins?.[name]?.files) || pins[name].files.length !== 2) problems.push(`pins.json does not name the two ${name} files`);
  return problems;
}

function readPinnedFile(root, file, want) {
  const bytes = readFileSync(join(root, file));
  const got = sha256(bytes);
  if (got !== want) throw new Error(`${file} has SHA-256 ${got}, pinned ${want}`);
  return bytes;
}

export function installTheme(dir, kit, pins) {
  readPinnedFile(dir, CUSTOM_STYLE, pins.sha256Before);
  const stylesheet = readPinnedFile(kit, 'assets/custom.scss', pins.sha256After);
  const fonts = FONTS.map((file) => [file, readFileSync(join(kit, 'assets', 'fonts', file))]);

  const dest = join(dir, 'quartz', 'static', 'fonts');
  mkdirSync(dest, { recursive: true });
  for (const [file, bytes] of fonts) writeFileSync(join(dest, file), bytes);
  writeFileSync(join(dir, CUSTOM_STYLE), stylesheet);
}

export function removeLine(text, lineNo, expected) {
  const nl = text.includes('\r\n') ? '\r\n' : '\n';
  const lines = text.split(nl);
  const got = lines[lineNo - 1]?.trim();
  if (got !== expected) throw new Error(`line ${lineNo} is ${JSON.stringify(got)}, expected ${JSON.stringify(expected)}`);
  lines.splice(lineNo - 1, 1);
  return lines.join(nl);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url) && process.argv[2] === '--env') {
  // node kit/site/lib/prepare-quartz.mjs --env <site folder> >> "$GITHUB_ENV"
  try { process.stdout.write(siteEnv(JSON.parse(readFileSync(join(process.argv[3] ?? '', 'site.json'), 'utf8')))); } catch (e) { console.error(`prepare: ${e.message}`); process.exit(1); }
} else if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [dir, siteDir] = process.argv.slice(2);
  if (!dir || !siteDir) { console.error('Usage: node kit/site/lib/prepare-quartz.mjs <quartz folder> <site folder>'); process.exit(2); }
  const kit = join(dirname(fileURLToPath(import.meta.url)), '..');
  const pins = JSON.parse(readFileSync(join(kit, 'pins.json'), 'utf8'));
  const q = pins.quartz;
  try {
    const git = (...a) => execFileSync('git', ['-C', dir, ...a], { encoding: 'utf8' }).trim();
    const head = git('rev-parse', 'HEAD'), tree = git('rev-parse', 'HEAD^{tree}');
    if (head !== q.commit) throw new Error(`HEAD is ${head}, pinned ${q.commit}`);
    const missing = pinProblems(pins);
    if (missing.length) throw new Error(missing.join('; '));
    if (tree !== q.tree) throw new Error(`tree is ${tree}, pinned ${q.tree}`);
    for (const [file, want] of Object.entries(q.sha256)) readPinnedFile(dir, file, want);
    const head_ = join(dir, q.removeLine.file);
    const patchedHead = removeLine(readFileSync(head_, 'utf8'), q.removeLine.line, q.removeLine.text);
    if (!existsSync(join(dir, q.removeDir))) throw new Error(`${q.removeDir} is missing`);
    const config = siteConfig(JSON.parse(readFileSync(join(kit, 'quartz.config.yaml'), 'utf8')), JSON.parse(readFileSync(join(siteDir, 'site.json'), 'utf8')));
    installTheme(dir, kit, q.customStyle);
    writeFileSync(head_, patchedHead);
    rmSync(join(dir, q.removeDir), { recursive: true });
    writeFileSync(join(dir, 'quartz.config.yaml'), `${JSON.stringify(config, null, 2)}\n`);
    console.log(`prepare: Quartz ${head.slice(0, 12)} (tree ${tree.slice(0, 12)}) with pinned core edits, local fonts and site config`);
  } catch (e) { console.error(`prepare: ${e.message}`); process.exit(1); }
}
