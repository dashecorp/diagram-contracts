#!/usr/bin/env node
// Config gate for the brain site (kit/site, B14, #84): conditions 2, 3, 6 and 14 of the Quartz 5.1.0 security review, checked on the
// Quartz tree right before the build. It refuses the build when:
//   - quartz.config.yaml enables any plugin but the reviewed ones, or a source that is not that exact npm name
//     (a bare owner/repo would be cloned from Git), or a source that is not a string;
//   - analytics is not null, fonts are not local, CDN caching is on, external link icons are on, the base URL is not
//     ours, or a layout group is used;
//   - quartz.ts is not the stock file, or quartz.lock.json or a .quartz/ folder exists (both make Quartz install code);
//   - QUARTZ_ALLOW_BROKEN_PLUGINS, QUARTZ_ALLOW_INCOMPATIBLE_PLUGINS or ESBUILD_BINARY_PATH is set.
// The config is JSON, which is valid YAML, so this gate reads exactly what Quartz reads.
// Run: node kit/site/lib/config-gate.mjs <quartz folder> <expected baseUrl>
import { readFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';

// The seven of the security review, plus description (owner, 2026-11-19, the review's second use): it fills the text that search uses.
export const PLUGINS = ['content-page', 'tag-page', 'tag-list', 'backlinks', 'search', 'graph', 'github-flavored-markdown', 'description'];
export const SOURCE_RE = new RegExp(`^@quartz-community/(${PLUGINS.join('|')})$`);
// Quartz's overrides, and every variable that makes Node load other code or modules: none may be set.
export const ENV_FORBIDDEN = ['QUARTZ_ALLOW_BROKEN_PLUGINS', 'QUARTZ_ALLOW_INCOMPATIBLE_PLUGINS', 'ESBUILD_BINARY_PATH',
  'NODE_OPTIONS', 'NODE_PATH', 'NODE_PRESERVE_SYMLINKS', 'NODE_PRESERVE_SYMLINK_MAIN', 'NODE_REPL_EXTERNAL_MODULE',
  'NODE_EXTRA_CA_CERTS', 'NODE_ICU_DATA', 'NODE_COMPILE_CACHE', 'NODE_V8_COVERAGE', 'UV_THREADPOOL_SIZE',
  // The dynamic loader's and the shell's: code loaded into every process, or run by every non-interactive shell.
  'LD_PRELOAD', 'LD_LIBRARY_PATH', 'LD_AUDIT', 'BASH_ENV', 'ENV'];
// npm reads every npm_config_* variable as configuration (scripts, registry, node options), in any letter case.
export const ENV_FORBIDDEN_PREFIXES = ['npm_config_'];
const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');
// The kit config pins the exact theme, including the root lightgray values sampled by the graph.
const reviewedTheme = JSON.parse(readFileSync(new URL('../quartz.config.yaml', import.meta.url), 'utf8')).configuration.theme;

export function checkConfig(cfg, baseUrl) {
  const problems = [];
  const c = cfg?.configuration ?? {};
  if (c.analytics !== null) problems.push('configuration.analytics must be null');
  if (c.theme?.fontOrigin !== 'local') problems.push('configuration.theme.fontOrigin must be local');
  if (c.theme?.cdnCaching !== false) problems.push('configuration.theme.cdnCaching must be false');
  if (!isDeepStrictEqual(c.theme, reviewedTheme)) problems.push('configuration.theme must match the kit theme exactly');
  if (c.baseUrl !== baseUrl) problems.push(`configuration.baseUrl must be ${baseUrl}`);
  if (!c.links || typeof c.links !== 'object' || c.links.externalLinkIcon !== false) problems.push('configuration.links.externalLinkIcon must be false');
  if (cfg?.layout?.groups) problems.push('layout groups are not allowed (they emit style attributes)');
  // A site behind Access is not indexed: no sitemap.xml, no RSS feed.
  if (c.contentIndex?.enableSiteMap !== false) problems.push('configuration.contentIndex.enableSiteMap must be false (the site is not indexed)');
  if (c.contentIndex?.enableRSS !== false) problems.push('configuration.contentIndex.enableRSS must be false');
  const plugins = cfg?.plugins;
  if (!Array.isArray(plugins)) return [...problems, 'plugins must be a list'];
  const seen = new Set();
  for (const [i, p] of plugins.entries()) {
    if (typeof p?.source !== 'string') { problems.push(`plugins[${i}].source is not a string`); continue; }
    if (!SOURCE_RE.test(p.source)) problems.push(`plugins[${i}].source ${JSON.stringify(p.source)} is not one of the reviewed npm plugins`);
    if (p.enabled !== true) problems.push(`plugins[${i}] (${p.source}) must be enabled: list only the plugins in use`);
    if (p.layout?.group || p.layout?.groupOptions) problems.push(`plugins[${i}] (${p.source}) uses a layout group`);
    if (seen.has(p.source)) problems.push(`plugins[${i}] (${p.source}) is listed twice`);
    seen.add(p.source);
  }
  for (const name of PLUGINS) if (!seen.has(`@quartz-community/${name}`)) problems.push(`plugin @quartz-community/${name} is missing`);
  return problems;
}

export function checkTree(dir, pins, env = process.env) {
  const problems = [];
  const stock = pins.quartz.sha256['quartz.ts'];
  if (!existsSync(join(dir, 'quartz.ts'))) problems.push('quartz.ts is missing');
  else if (sha256(readFileSync(join(dir, 'quartz.ts'))) !== stock) problems.push('quartz.ts is not the stock file');
  if (existsSync(join(dir, 'quartz.lock.json'))) problems.push('quartz.lock.json exists');
  if (existsSync(join(dir, '.quartz'))) problems.push('a .quartz/ folder exists');
  for (const k of ENV_FORBIDDEN) if (env[k] !== undefined) problems.push(`${k} is set`);
  for (const k of Object.keys(env).sort()) if (ENV_FORBIDDEN_PREFIXES.some((p) => k.toLowerCase().startsWith(p))) problems.push(`${k} is set`);
  if (env.CI !== 'true') problems.push('CI is not "true" (plugin load failures must fail the build)');
  return problems;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [dir, baseUrl] = process.argv.slice(2);
  if (!dir || !baseUrl) { console.error('Usage: node kit/site/lib/config-gate.mjs <quartz folder> <expected baseUrl>'); process.exit(2); }
  const pins = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'pins.json'), 'utf8'));
  let cfg;
  try { cfg = JSON.parse(readFileSync(join(dir, 'quartz.config.yaml'), 'utf8')); } catch (e) { console.error(`config gate: quartz.config.yaml is not JSON: ${e.message}`); process.exit(1); }
  const problems = [...checkConfig(cfg, baseUrl), ...checkTree(dir, pins)];
  if (problems.length) { console.error(`config gate refused the build:\n${problems.map((p) => `- ${p}`).join('\n')}`); process.exit(1); }
  console.log(`config gate: the ${PLUGINS.length} reviewed plugins, stock quartz.ts, no lock file, no .quartz/, local fonts, no analytics`);
}
