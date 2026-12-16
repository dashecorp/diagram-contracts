// Docs kit (build step C2, issue #298): reading a Markdown table row cell by cell, for the decisions log's ledger
// (decisions-ledger.ts) and a repository's own table checkers. Moved here from tools/verify/scenario-coverage.ts.
// Plain Node, no package (ADR 0002).

/** Cell texts that hold no statement. */
const PLACEHOLDERS = new Set(['tbd', 'todo', '-', '?', 'n/a'])

/** Match the opening even if a tag continues on another line. Markdown autolinks such as <https://...> are links. */
export const HTML_OPEN = /<(?:[!?]|\/?[a-zA-Z][a-zA-Z0-9-]*(?=[\s/>]|$))/

/** The cells of a table row, split at each `|` that is not escaped (an escaped `\|` stays in its cell), trimmed. */
export function tableCells(text: string): string[] {
  return text.trim().replace(/^\|/, '').replace(/(?<!\\)\|$/, '').split(/(?<!\\)\|/).map(cell => cell.trim())
}

/** Whether a cell holds no statement: empty, or a placeholder (TBD, TODO, -, ?, n/a). */
export function emptyCell(cell: string): boolean {
  return !cell || PLACEHOLDERS.has(cell.toLowerCase())
}
