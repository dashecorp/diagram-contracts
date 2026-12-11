// Mermaid diagrams for the brain site, drawn as SVG at build time (kit 1.4.0, option B of the Mermaid security
// review). The Mermaid code in the brain's Markdown stays the only source. This file is the content gate's part:
// each ```mermaid fence becomes <sha256>.mmd. Only flowchart, graph and sequenceDiagram are allowed; init directives,
// front matter, click, href, link, callback and actor-menu statements, shape data (`@{`, which is how image and icon shapes are
// written), url(), HTML tags other than <br> and javascript: are refused. In the page, the fence becomes a light and a
// dark picture and a "Diagram source" block with the exact code, its file and its revision. The SVG gate is in
// svg-gate.mjs.
import { createHash } from 'node:crypto';

const sha256 = (data) => createHash('sha256').update(data).digest('hex');

export const DIAGRAM_TYPES = { flowchart: 'Flowchart', graph: 'Flowchart', sequenceDiagram: 'Sequence diagram' };
export const MAX_SOURCE = 50000; // Mermaid's default maxTextSize
export const DIAGRAM_DIR = 'static/diagrams';
export const SVG_NAME_RE = /^([0-9a-f]{64})-(light|dark)\.svg$/;

// Fenced code blocks as CommonMark reads them (0.31, section 4.5), the one helper every gate step uses (kit 1.4.4).
// An opener is three or more backticks or tildes at the start of a line (see below), then the info string. A backtick
// opener whose info string holds a backtick is not a fence in CommonMark but a paragraph, while a looser reader could
// take it for one; the kit refuses such a line rather than guess. A closer is the same character, at least as long
// as the opener, with only spaces or tabs after it. A fence left open runs to the end of the text.
// The kit models top-level fences only. Inside a list item or a block quote, where a fence opens and closes depends
// on the container's indentation, and a gate that guessed wrong would leave raw HTML unescaped. So outside a fence,
// a fence marker after a list marker or ">", or after any indentation (a fence at list depth, or a fence line in an
// indented code block), fails the build. A fence the kit accepts opens at the start of a line, where CommonMark
// reads it at the top level, and closes with up to three spaces in, as CommonMark's does.
const FENCE_RE = /^ {0,3}(`{3,}|~{3,})(.*)$/;
const CONTAINER_FENCE_RE = /^[ \t]*(?:(?:[-+*]|\d{1,9}[.)])[ \t]+|>[ \t]?)+(`{3,}|~{3,})/;
const INDENTED_FENCE_RE = /^[ \t]+(`{3,}|~{3,})/;
export function fenceOpen(line, where = 'a line') {
  if (CONTAINER_FENCE_RE.test(line)) throw new Error(`${where}: a code fence in a list item or a block quote is refused (the kit reads fences at the top level only; move the code block out of the list or quote)`);
  if (INDENTED_FENCE_RE.test(line)) throw new Error(`${where}: an indented code fence line is refused (the kit reads fences at the top level only; start the fence at the beginning of the line)`);
  const m = FENCE_RE.exec(line);
  if (!m) return null;
  if (m[1][0] === '`' && m[2].includes('`')) throw new Error(`${where}: a line that starts with backticks and has a backtick after them is refused (CommonMark does not read it as a code fence; write the inline code elsewhere in the line or use a ~~~ fence)`);
  return { fence: m[1], info: m[2] };
}
export function fenceCloses(line, fence) {
  const m = FENCE_RE.exec(line);
  return !!m && m[1][0] === fence[0] && m[1].length >= fence.length && /^[ \t]*\r?$/.test(m[2]);
}
// For each line of a text, whether it belongs to a fenced code block (its opener, content or closer).
export function codeLines(text, lineOffset = 0) {
  let fence = null;
  return text.split('\n').map((line, i) => {
    if (fence) {
      if (fenceCloses(line, fence)) fence = null;
      return true;
    }
    const o = fenceOpen(line, `line ${i + 1 + lineOffset}`);
    if (o) fence = o.fence;
    return !!o;
  });
}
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
  // Mermaid ends a statement at a newline or a ";", so each statement is checked, not only each line. In a flowchart
  // a quoted label is one token, so its text is blanked first; in a sequence diagram a message ends at ";" even
  // inside quotes, so nothing is blanked there.
  const flow = /^\s*(flowchart|graph)(?=\s|;|$)/.test(first ?? '');
  const STATEMENT_RE = /^\s*(click|links?|callback|properties|details|href)(?=\s|$)/i;
  // Statements whose values are CSS. A CSS escape (\75rl( for url() would hide a word from the checks below, so a
  // backslash in one is refused (kit 1.4.4); the SVG gate refuses one in the drawn CSS too.
  const CSS_STATEMENT_RE = /^\s*(style|classDef|linkStyle)(?=\s|$)/i;
  for (const [i, line] of lines.entries()) {
    if (/^\s*%%/.test(line)) continue;
    for (const s of (flow ? line.replace(/"[^"\n]*"/g, '""') : line).split(';')) {
      const k = STATEMENT_RE.exec(s);
      if (k) problems.push(`line ${i + 1}: a ${k[1].toLowerCase()} statement (links, clicks, callbacks and actor menus are refused)`);
      const c = CSS_STATEMENT_RE.exec(s);
      // The whole line, quotes included: a quoted value is blanked above, but still reaches the drawn CSS.
      if (c && line.includes('\\')) problems.push(`line ${i + 1}: a backslash in a ${c[1]} statement (CSS escapes are refused)`);
    }
  }
  const RULES = [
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

// Takes each ```mermaid fence (at the start of a line, info string exactly "mermaid") out of a page body and puts a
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
  const isMermaid = (o) => o && /^\s*mermaid\s*$/.test(o.info);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (fence) {
      if (fenceCloses(line, fence)) fence = null;
      out.push(line);
      continue;
    }
    const where = `line ${i + 1 + lineOffset}`;
    const m = fenceOpen(line, where);
    if (/^\s*<!--\s*diagram-source\b/i.test(line)) {
      const o = ORIGIN_RE.exec(line);
      const parsed = o ? parseOrigin(o[1]) : null;
      if (!parsed) throw new Error(`${where}: the diagram-source marker is not <!-- diagram-source: <repository path>[#L<line>] --> with a plain relative path`);
      if (!isMermaid(fenceOpen(lines[i + 1] ?? '', `line ${i + 2 + lineOffset}`))) throw new Error(`${where}: a diagram-source marker must be directly before a mermaid fence`);
      origin = parsed;
      continue;
    }
    if (isMermaid(m)) {
      const open = m.fence;
      let j = i + 1;
      while (j < lines.length && !fenceCloses(lines[j], open)) j++;
      if (j >= lines.length) throw new Error(`line ${i + 1 + lineOffset}: a mermaid fence is not closed`);
      const source = lines.slice(i + 1, j).join('\n');
      diagrams.push({ line: i + 1 + lineOffset, source, fence: open, hash: sha256(source), origin });
      origin = null;
      out.push(`${MARK}${diagrams.length - 1}`);
      i = j;
      continue;
    }
    if (m) fence = m.fence;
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
  // Kit 1.4.4: a plain link to each picture, so a wide diagram can be opened on its own and zoomed in the browser.
  // assets/custom.scss shows the one for the reader's colour scheme, as it does for the pictures. Opened on its own,
  // an SVG gets the /static/diagrams/* policy of headers.mjs (no script, nothing loaded) and nosniff.
  const full = ['light', 'dark'].map((t) => `[Open full size](${rel}${DIAGRAM_DIR}/${d.hash}-${t}.svg)`).join(' ');
  return [
    `![${alt}](${rel}${DIAGRAM_DIR}/${d.hash}-light.svg)![${alt}](${rel}${DIAGRAM_DIR}/${d.hash}-dark.svg)`,
    '',
    `Diagram source: \`${from.path.replace(/`/g, '')}\`${from.line ? `, line ${from.line}` : ''}${at}${view} · ${full}`,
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
