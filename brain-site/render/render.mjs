#!/usr/bin/env node
// The brain site kit's diagram renderer (kit 1.4.0, option B of the Mermaid security review). The render job runs it
// only through contain.sh: as nobody, with no-new-privs, in an empty network namespace, from a folder it cannot
// write, with the pinned mermaid 12.3.0, @mermaid-js/mermaid-cli 12.2.0 and puppeteer 25.19.0 installed from
// package-lock.json with npm ci --ignore-scripts, and the runner image's Chrome (PUPPETEER_EXECUTABLE_PATH).
// Each <sha256>.mmd in the input folder, whose name must be the SHA-256 of its text, is drawn twice, light and dark,
// as <sha256>-light.svg and <sha256>-dark.svg. The Mermaid configuration is the kit's alone: securityLevel strict,
// htmlLabels off (plain SVG text, no foreignObject), deterministic ids, the default size limits, no icon packs, no
// embedded fonts. One diagram that takes longer than the timeout, or fails to parse, fails the run.
// Run: node render.mjs <folder of .mmd files> <output folder>
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import puppeteer from 'puppeteer';
import { renderMermaid } from '@mermaid-js/mermaid-cli';

export const TIMEOUT_MS = 30000;
const FONT = 'Arial, Helvetica, "Liberation Sans", sans-serif';
const BASE = {
  startOnLoad: false,
  securityLevel: 'strict',
  htmlLabels: false,
  flowchart: { htmlLabels: false },
  deterministicIds: true,
  maxTextSize: 50000,
  maxEdges: 500,
  theme: 'base',
};
// The kit's light and dark tokens (quartz.config.yaml and assets/custom.scss).
const THEMES = {
  light: {
    darkMode: false, fontFamily: FONT, background: '#ffffff', primaryColor: '#ffffff', primaryTextColor: '#1d1d1f',
    primaryBorderColor: '#4338ca', lineColor: '#595959', textColor: '#1d1d1f', secondaryColor: '#dbd4ec',
    tertiaryColor: '#f5f5f7', mainBkg: '#ffffff', nodeBorder: '#4338ca', clusterBkg: '#f5f5f7', clusterBorder: '#8b8397',
    edgeLabelBackground: '#f5f5f7', actorBkg: '#ffffff', actorBorder: '#4338ca', actorTextColor: '#1d1d1f',
    actorLineColor: '#8b8397', signalColor: '#1d1d1f', signalTextColor: '#1d1d1f', labelBoxBkgColor: '#dbd4ec',
    labelBoxBorderColor: '#4338ca', labelTextColor: '#1d1d1f', loopTextColor: '#1d1d1f', noteBkgColor: '#ffc092',
    noteBorderColor: '#1d1d1f', noteTextColor: '#1d1d1f', activationBkgColor: '#dbd4ec',
    activationBorderColor: '#4338ca', sequenceNumberColor: '#ffffff',
  },
  dark: {
    darkMode: true, fontFamily: FONT, background: '#151121', primaryColor: '#151121', primaryTextColor: '#f5f0ff',
    primaryBorderColor: '#c4a4ff', lineColor: '#beb4d0', textColor: '#f5f0ff', secondaryColor: '#1d1730',
    tertiaryColor: '#0c0a12', mainBkg: '#151121', nodeBorder: '#c4a4ff', clusterBkg: '#1d1730', clusterBorder: '#736a85',
    edgeLabelBackground: '#1d1730', actorBkg: '#151121', actorBorder: '#c4a4ff', actorTextColor: '#f5f0ff',
    actorLineColor: '#736a85', signalColor: '#f5f0ff', signalTextColor: '#f5f0ff', labelBoxBkgColor: '#1d1730',
    labelBoxBorderColor: '#c4a4ff', labelTextColor: '#f5f0ff', loopTextColor: '#f5f0ff', noteBkgColor: '#392e4c',
    noteBorderColor: '#ffc092', noteTextColor: '#f5f0ff', activationBkgColor: '#392e4c',
    activationBorderColor: '#c4a4ff', sequenceNumberColor: '#0c0a12',
  },
};

const within = (promise, ms, what) => Promise.race([promise,
  new Promise((_, reject) => setTimeout(() => reject(new Error(`${what} took longer than ${ms} ms`)), ms).unref())]);

const [inDir, outDir] = process.argv.slice(2);
if (!inDir || !outDir) { console.error('Usage: node render.mjs <folder of .mmd files> <output folder>'); process.exit(2); }
let browser;
try {
  const files = readdirSync(inDir).filter((n) => n.endsWith('.mmd')).sort();
  const jobs = files.map((name) => {
    const text = readFileSync(join(inDir, name), 'utf8');
    const hash = createHash('sha256').update(text).digest('hex');
    if (name !== `${hash}.mmd`) throw new Error(`${name} is not named by the SHA-256 of its text`);
    return { hash, text };
  });
  const executablePath = process.env.PUPPETEER_EXECUTABLE_PATH;
  if (!executablePath) throw new Error('PUPPETEER_EXECUTABLE_PATH names no Chrome');
  browser = await puppeteer.launch({
    executablePath, headless: true, pipe: true,
    args: ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage', '--no-first-run', '--no-default-browser-check',
      '--disable-extensions', '--disable-background-networking', '--disable-sync', '--disable-component-update'],
  });
  console.log(`render: ${await browser.version()}`);
  for (const { hash, text } of jobs) {
    for (const [theme, themeVariables] of Object.entries(THEMES)) {
      const mermaidConfig = { ...BASE, deterministicIDSeed: hash, themeVariables };
      const { data } = await within(renderMermaid(browser, text, 'svg', {
        backgroundColor: 'transparent', mermaidConfig, fontEmbed: false, svgId: `d${hash.slice(0, 16)}-${theme}`,
      }), TIMEOUT_MS, `${hash}.mmd (${theme})`);
      writeFileSync(join(outDir, `${hash}-${theme}.svg`), data);
    }
    console.log(`render: ${hash}.mmd drawn light and dark`);
  }
  writeFileSync(join(outDir, 'rendered.txt'), `${jobs.length} diagram(s)\n`);
  await within(browser.close(), 10000, 'closing Chrome');
  console.log(`render: ${jobs.length} diagram(s), ${jobs.length * 2} SVG file(s)`);
} catch (e) {
  console.error(`render: ${e.message}`);
  process.exit(1);
}
