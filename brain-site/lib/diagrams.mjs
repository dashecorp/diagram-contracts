// Mermaid diagrams for the brain site, drawn as SVG at build time (kit 1.4.0, option B of the Mermaid security
// review). The Mermaid code in the brain's Markdown stays the only source. This file is the content gate's part:
// each ```mermaid fence becomes <sha256>.mmd. Only flowchart, graph and sequenceDiagram are allowed; init directives,
// front matter, click, href, link and callback lines, shape data (`@{`, which is how image and icon shapes are
// written), url(), HTML tags other than <br> and javascript: are refused. In the page, the fence becomes a light and a
// dark picture and a "Diagram source" block with the exact code, its file and its revision. The SVG gate is in
// svg-gate.mjs.
import { createHash } from 'node:crypto';

const sha256 = (data) => createHash('sha256').update(data).digest('hex');

export const DIAGRAM_TYPES = { flowchart: 'Flowchart', graph: 'Flowchart', sequenceDiagram: 'Sequence diagram' };
export const MAX_SOURCE = 50000; // Mermaid's default maxTextSize
export const DIAGRAM_DIR = 'static/diagrams';
export const SVG_NAME_RE = /^([0-9a-f]{64})-(light|dark)\.svg$/;
const MARK = 'KITDIAGRAM-';

// What is wrong with one diagram's source, or [] when it may be drawn.
export function diagramProblems(src) {
  const problems = [];
  if (src.length > MAX_SOURCE) problems.push(`longer than ${MAX_SOURCE} characters`);
  if (src.includes('%%{')) problems.push('a %%{ directive (init and config are the kit\'s)');
  const lines = src.split('\n');
  const first = lines.find((l) => l.trim() && !/^\s*%%/.test(l));
  if (first === undefined) problems.push('no diagram');
  else if (/^\s*---\s*$/.test(first)) problems.push('front matter (config is the kit\'s)');
  else if (!/^\s*(flowchart|graph|sequenceDiagram)(?=\s|;|$)/.test(first)) problems.push(`type ${JSON.stringify(first.trim().split(/[\s;]/)[0].slice(0, 40))} is not one of ${Object.keys(DIAGRAM_TYPES).join(', ')}`);
  const RULES = [
    [/^\s*click\s/i, 'a click line'],
    [/^\s*links?\s/i, 'a link or links line'],
    [/^\s*(properties|details)\s/i, 'an actor menu line'],
    [/\bhref\b/i, 'an href'],
    [/\bcall\s+[A-Za-z_$]/i, 'a callback'],
    [/@\{/, 'shape data (@{ … }: image and icon shapes)'],
    [/url\s*\(/i, 'a url()'],
    [/javascript\s*:/i, 'javascript:'],
    [/<(?!br\s*\/?>)[A-Za-z!?/]/i, 'an HTML tag (only <br> is allowed)'],
  ];
  for (const [i, line] of lines.entries()) {
    if (/^\s*%%/.test(line)) continue;
    for (const [re, what] of RULES) if (re.test(line)) problems.push(`line ${i + 1}: ${what}`);
  }
  return problems;
}

export const typeOf = (src) => /^\s*(flowchart|graph|sequenceDiagram)/m.exec(src.split('\n').filter((l) => !/^\s*%%/.test(l)).join('\n'))?.[1];

// Alt text: the diagram's accTitle, else its type. One line, without the characters Markdown or HTML would read.
export function altOf(src) {
  const t = /^\s*accTitle\s*:\s*(.+)$/m.exec(src)?.[1] ?? `${DIAGRAM_TYPES[typeOf(src)] ?? 'Diagram'}; its source follows`;
  return t.replace(/[[\]\\<>`*_]/g, '').replace(/\s+/g, ' ').trim().slice(0, 200);
}

// Takes each ```mermaid fence (at most three spaces in, info string exactly "mermaid") out of a page body and puts a
// placeholder line in its place. Fences of any other language, and anything inside them, are left alone. An
// unclosed mermaid fence is refused. lineOffset is the number of lines before the body (the dropped frontmatter).
// A page generated from another file names a diagram's real source on the line right before its fence:
//   <!-- diagram-source: brain/README.md#L14 -->
// The path is repository-relative, of plain segments (no "..", ".", leading "/" or backslash); "#L<line>" is
// optional. The marker line is taken out of the page. A marker that is malformed, or not directly followed by a
// mermaid fence, is refused. Whether the file may be named is the content gate's check (originProblem).
export const ORIGIN_RE = /^ {0,3}<!--\s*diagram-source:\s*(\S+?)\s*-->\s*$/;
export const ORIGIN_PATH_RE = /^[A-Za-z0-9_][A-Za-z0-9_.-]*(\/[A-Za-z0-9_][A-Za-z0-9_.-]*)*$/;
export function parseOrigin(value) {
  const m = /^([^#]+)(?:#L([1-9][0-9]{0,6}))?$/.exec(value);
  if (!m || !ORIGIN_PATH_RE.test(m[1]) || m[1].split('/').some((s) => s === '..' || s === '.')) return null;
  return { path: m[1], line: m[2] ? Number(m[2]) : null };
}

export function extractDiagrams(body, lineOffset = 0) {
  if (body.includes(MARK)) throw new Error('the page holds the kit\'s diagram placeholder');
  const lines = body.split('\n');
  const out = [], diagrams = [];
  let fence = null, origin = null;
  const isMermaid = (m) => m && /^\s*mermaid\s*$/.test(m[2]) && !(m[1][0] === '`' && m[2].includes('`'));
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const m = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (fence) {
      if (m && m[1][0] === fence[0] && m[1].length >= fence.length && !m[2].trim()) fence = null;
      out.push(line);
      continue;
    }
    if (/^\s*<!--\s*diagram-source\b/i.test(line)) {
      const o = ORIGIN_RE.exec(line);
      const parsed = o ? parseOrigin(o[1]) : null;
      if (!parsed) throw new Error(`line ${i + 1 + lineOffset}: the diagram-source marker is not <!-- diagram-source: <repository path>[#L<line>] --> with a plain relative path`);
      if (!isMermaid(/^ {0,3}(`{3,}|~{3,})(.*)$/.exec(lines[i + 1] ?? ''))) throw new Error(`line ${i + 1 + lineOffset}: a diagram-source marker must be directly before a mermaid fence`);
      origin = parsed;
      continue;
    }
    if (isMermaid(m)) {
      const open = m[1];
      let j = i + 1;
      while (j < lines.length) {
        const c = /^ {0,3}(`{3,}|~{3,})\s*$/.exec(lines[j]);
        if (c && c[1][0] === open[0] && c[1].length >= open.length) break;
        j++;
      }
      if (j >= lines.length) throw new Error(`line ${i + 1 + lineOffset}: a mermaid fence is not closed`);
      const source = lines.slice(i + 1, j).join('\n');
      diagrams.push({ line: i + 1 + lineOffset, source, fence: open, hash: sha256(source), origin });
      origin = null;
      out.push(`${MARK}${diagrams.length - 1}`);
      i = j;
      continue;
    }
    if (m) fence = m[1];
    out.push(line);
  }
  return { body: out.join('\n'), diagrams };
}

// The page markup for one diagram, written for the page at `file` (its output path): the light and the dark
// picture in one paragraph, a line naming the source file and revision (a link when `link` is a URL), and the
// exact code as a mermaid code block.
// The source a diagram names: its origin marker's file and line, or else the page's file and the fence's line.
export const sourceOf = (d, file) => (d.origin ? { path: d.origin.path, line: d.origin.line } : { path: file, line: d.line });

export function diagramMarkup(d, file, { source, revision, linkFor }) {
  const depth = file.split('/').length - 1;
  const rel = depth ? '../'.repeat(depth) : './';
  const alt = altOf(d.source);
  const at = revision ? ` at revision \`${revision.replace(/`/g, '')}\`` : '';
  const from = sourceOf(d, source);
  const link = linkFor ? linkFor(from) : null;
  const view = link ? ` · [View the file](${link})` : '';
  return [
    `![${alt}](${rel}${DIAGRAM_DIR}/${d.hash}-light.svg)![${alt}](${rel}${DIAGRAM_DIR}/${d.hash}-dark.svg)`,
    '',
    `Diagram source: \`${from.path.replace(/`/g, '')}\`${from.line ? `, line ${from.line}` : ''}${at}${view}`,
    '',
    `${d.fence}mermaid`,
    d.source,
    d.fence,
  ].join('\n');
}

export function putDiagrams(body, diagrams, file, info) {
  return body.split('\n').map((line) => {
    if (!line.startsWith(MARK)) return line;
    const d = diagrams[Number(line.slice(MARK.length))];
    if (!d) throw new Error('a diagram placeholder names no diagram');
    return diagramMarkup(d, file, info);
  }).join('\n');
}

// The link to a page's file at a revision, when the site names a repository (site.json "sourceUrl", such as
// https://github.com/owner/repo/blob) and the build passes one.
export const SOURCE_URL_RE = /^https:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\/blob$/;
export const REVISION_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/;
export function sourceLink(sourceUrl, revision, file) {
  if (!sourceUrl || !revision) return null;
  if (!SOURCE_URL_RE.test(sourceUrl)) throw new Error('site.json: sourceUrl is https://github.com/<owner>/<repo>/blob');
  return `${sourceUrl}/${revision}/${file.split('/').map(encodeURIComponent).join('/')}`;
}
