// Turn Quartz's adjacent light/dark images into a scrollable card and a native full-size popover.
// Run on the built HTML, before csp.mjs. Quartz has already resolved each asset under the site's base path.
import { copyFileSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { htmlFiles } from './csp.mjs';
import { DIAGRAM_DIR } from './diagrams.mjs';

// Only the kit's image pair, including matching directory, source hash and width tag.
// Reuse Quartz's escaped alt attributes without decoding them into markup.
const pair = /<p>\s*(<img src="((?:\.\.?\/)*static\/diagrams\/([0-9a-f]{64}))-light\.svg(#w(\d+))?" alt="[^"]*"\s*\/?>)\s*(<img src="\2-dark\.svg\4" alt="[^"]*"\s*\/?>)\s*<\/p>/g;

// A wide flowchart can have one isolated node at the left and a whole column of events at the right.
// Compare the node centres in the top half of its outer thirds. Other layouts keep their reading order.
export function startsAtRight(svg) {
  const box = /<svg\b[^>]*\bviewBox="([^"]+)"/.exec(svg)?.[1].split(/\s+/).map(Number);
  if (!box || box.length !== 4) return false;
  const [x, y, width, height] = box;
  let left = 0, right = 0;
  for (const [, cx, cy] of svg.matchAll(/<g class="node [^"]*"[^>]*? transform="translate\(([-\d.]+),\s*([-\d.]+)\)"/g)) {
    if (Number(cy) - y > height / 2) continue;
    if (Number(cx) - x < width / 3) left++;
    if (Number(cx) - x > width * 2 / 3) right++;
  }
  return right >= left + 3;
}

const tableStyle = 'table-hints.css';

export function diagramViews(html, readDiagram, tableStyleHref = tableStyle) {
  // The visible overflow hint owns the tab stop, even in browsers that also focus scrollers.
  const withTables = html.replace(/<div class="table-container">(?=\s*<table[\s>])/g,
    '<div class="table-container" role="region" aria-label="Table" tabindex="-1">' +
    '<div class="table-overflow"><span class="table-hint" tabindex="0">Scroll sideways</span></div>');
  const link = `<link rel="stylesheet" href="${tableStyleHref}"/>`;
  if (withTables !== html) {
    html = withTables.includes(link) ? withTables : withTables.replace('</head>', link + '</head>');
  }
  let count = 0;
  return html.replace(pair, (_, light, _path, hash, _tag, bucket, dark) => {
    const id = `diagram-reader-${hash}-${++count}`;
    const images = light + dark;
    const wide = !bucket || Number(bucket) >= 1100;
    const svg = wide ? readDiagram(hash) : '';
    const start = wide && startsAtRight(svg) ? ' dir="rtl"' : '';
    let hint = 'Scroll sideways';
    if (wide) {
      const height = Number(/<svg\b[^>]*?\sheight="(\d+)"/.exec(svg)?.[1]);
      hint = height * 0.68 > 400 ? 'Scroll across and down' : 'Scroll to explore';
    }
    return `<figure class="brain-diagram" data-width="${bucket ?? 'unknown'}">
<div class="diagram-tools"><span class="diagram-hint">${hint}</span><button type="button" popovertarget="${id}">Open full size</button></div>
<div class="diagram-viewport"${start} role="region" aria-label="Diagram" tabindex="0">${images}</div>
<div popover id="${id}" class="diagram-reader" role="dialog" aria-label="Full-size diagram">
<div class="diagram-tools"><span>Full-size diagram</span><button type="button" popovertarget="${id}" popovertargetaction="hide" autofocus>Back to page</button></div>
<div class="diagram-viewport" role="region" aria-label="Full-size drawing" tabindex="0">${images}</div>
</div></figure>`;
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (!process.argv[2]) throw new Error('Usage: node diagram-views.mjs <built site folder>');
  const root = resolve(process.argv[2]);
  const stylePath = join(root, tableStyle);
  copyFileSync(new URL('../assets/' + tableStyle, import.meta.url), stylePath);
  const readDiagram = (hash) => readFileSync(join(root, DIAGRAM_DIR, `${hash}-light.svg`), 'utf8');
  for (const file of htmlFiles(root)) {
    const before = readFileSync(file, 'utf8');
    const after = diagramViews(before, readDiagram, relative(dirname(file), stylePath).split(sep).join('/'));
    if (after !== before) writeFileSync(file, after);
  }
}
