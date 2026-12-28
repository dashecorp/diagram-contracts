// Patches @quartz-community/search 1.0.3 after npm ci, called by patch-graph.mjs, so that a site needs no new build step
// (seb-source#232). As published, the search splits text only at spaces and matches from the start of each piece, so
// "pages.dev" does not find "*.pages.dev", nor "ci.yml" the path "docs/ci.yml". The patch gives the index each piece
// again from the start of every word in it: "docs/ci.yml" as "docs/ci.yml", "ci.yml" and "yml". A piece is cut at 32
// characters, in the pages and in the reader's words alike, which keeps long addresses from filling the index.
// The words under a result are cut out where most pieces start with a searched word. With the patch a piece counts when
// a searched word stands at the start of any word in it, or a card for "ci.yml" in "docs/ci.yml" would show the end of the
// page. The marks before a searched word are left out, as in the index.
// Both dist files hold the script and are byte-identical. Each text to replace must occur exactly once per file, and the
// SHA-256 of each file is checked against pins.json first.

const EDITS = [
  // The end of the plugin's word splitter as published: `e` is the list of pieces it returns. The script stands in a
  // template literal in the dist file, so a backslash is written twice there.
  ["the search's word splitter",
    'return n!==-1&&e.push(i.slice(n)),e},le=new ln.Document(',
    'return n!==-1&&e.push(i.slice(n)),[...new Set(e.flatMap(w=>{let p=[...w.matchAll(/[\\\\p{L}\\\\p{N}]+/gu)].map(m=>w.slice(m.index,m.index+32));return p.length?p:[w.slice(0,32)]}))]},le=new ln.Document('],
  // Which pieces of the page count as a match when the words under a result are chosen.
  ["the search's match in a result card",
    'l=c=>r.some(g=>c.toLowerCase().startsWith(g.toLowerCase()))',
    'v=r.map(g=>g.toLowerCase().replace(/^[^\\\\p{L}\\\\p{N}]+(?=[\\\\p{L}\\\\p{N}])/u,"")),l=c=>{let w=c.toLowerCase();return v.some(g=>{for(let k=w.indexOf(g);k>=0;k=w.indexOf(g,k+1))if(k===0||/[^\\\\p{L}\\\\p{N}]/u.test(w[k-1]))return!0;return!1})}'],
];

export function patchSearchText(text) {
  let out = text;
  for (const [what, from, to] of EDITS) {
    const n = out.split(from).length - 1;
    if (n !== 1) throw new Error(`${what} occurs ${n} times, expected once`);
    out = out.replace(from, () => to);
  }
  return out;
}
