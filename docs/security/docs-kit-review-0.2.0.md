---
title: "Security re-review: the Docs Standard kit 0.2.0 (v0.2 vocabulary, check inventory, rulings log, fix --write)"
kind: working-paper
status: draft
owner: lead
date: 2026-12-15
purpose: "Issue #347: the independent re-review of kit 0.2.0 that consumer condition C8 asks for, before any consumer vendors or re-pins it"
---

# Security re-review: the Docs Standard kit 0.2.0

**Verdict: REQUEST CHANGES.** Fix H1 and M1 to M5 before 0.2.0 is cut. The lows may follow.

What holds: evidence stays bound to its runner through the new `check --junit` (area 3). The config refuses every path
that leaves the repository (area 6). `fix --write` follows no link that is in place when it starts, and keeps BOM, CRLF
and file mode (area 5). The kit starts no new program, and the whole `ci.yml` check job passes at the head.

What does not hold is the promise of the two new guards. The rulings log is called append-only, but one Markdown edit
can show readers a changed ruling while `scope` and `check` pass (H1). The inventory exists so that a missing check
fails, but switching it on loosens the rules for current pages (M1), an active page can leave its checks by changing
its type (M2), and a claim removed together with its marker is never mentioned (M3). None of this runs code or reaches
a secret. The findings are about what a green check means. The owner decides; this is a recommendation.

Written 2026-12-15 by a reviewer that did not write the kit: Claude Fable 5.2 (`claude-fable-5-2`). Issue #347 names
Claude Fable 5.1; the session ran its successor, which is also neither of the authors' models (GPT-6.2-Astra in Codex,
Claude Opus 5.5). Read: `tools/docs-kit/` at `f61b242a8ec0b60f407f6dc1155bcfb4a79e2322`, version `0.2.0-pre`, pull
requests #332, #333, #334 and #339. Probes ran in Docker `node:24.22.3` (arm64) with no network.

## 1. Scope and threat model

Read in diff and in full: `schema.ts`, `inventory.ts`, `rulings.ts`, `fix.ts`, `diagrams.ts`, `frontmatter.ts`. Read in
diff, with the functions they call: `standard.ts`, `scope.ts`, `config.ts`, `evidence.ts`, `docs-kit.ts`,
`generated-blocks.ts`, `decisions.ts`, the README and
[docs-kit-review-0.2.0-changes.md](docs-kit-review-0.2.0-changes.md), whose six areas this review follows.

The attacker is the one of the [0.1.1 review](docs-kit-review-0.1.1.md): the author of a pull request, who writes
Markdown, the inventory, the config and tests. The asset is the required check's meaning: a page says `active` or
`verified` only when CI holds it. Condition C3 makes a change to the config, the fields file and the workflow wait for
the owner. It does not name the inventory file or the rulings log, which did not exist then.

**High** means a guard's promise fails in one pull request that touches no file C3 gates, and the kit reports success.
**Medium** means a protection of 0.1.1 is lost, or a new guard can be switched off unseen. **Low** costs only the
author, needs a gated edit or another process, or is older than 0.2.0.

## 2. Findings

### High

**H1. An append-only log can be rewritten for its readers in one Markdown edit.** `tools/docs-kit/rulings.ts:14-38`
(`rulingTable`) takes the first lines that start with a pipe from `markdownBody`, which blanks fences and front matter
but not HTML comments. `rulingAppendProblems` (`:84-91`) compares those rows, whether or not a reader can see them.

Reproduction (probe G1): the base log holds `R1 ... "Keep the review notes."`. The pull request puts a comment opening
before the table and a comment closing after it, then adds a table whose rows have no leading pipe (valid in GitHub's
Markdown) with `R1 ... "Drop the review notes."`. Result: `scope` exit 0, `check` exit 0, 0 violations. GitHub's
Markdown API renders only the changed ruling. The diff holds added lines only, which is what a reviewer expects of an
append-only log. The same passes with an HTML table over a hidden `div`, with the whole log commented out, and with a
note under the table that says R1 is withdrawn (probes D6 to D6c).

`docs/decisions-log.md` has the same gap: the log commented out passes `scope` (probe G2). Kit 0.1.1 does the same, so
that half is older than this release and was missed by the earlier reviews.

**Fix:** hold the whole file, not the rows found in it. A rulings log is an optional front matter block, one heading,
fixed introductory prose and one table that ends the file. `check` refuses an HTML comment, any other HTML, and any
line after the table. `scope` requires the head's text to start with the base's text (line endings aside), so only
added rows at the end pass. For the decisions log, refuse a comment or other HTML that opens outside a row. Add G1, D6b
and G2 as regression tests.

### Medium

**M1. An inventory loosens the rules for current pages.** `tools/docs-kit/standard.ts:1658` reads every guide as
`draft` when an inventory is configured, and `:1674` turns off the rule that each block of a current reference is
verified. Probe B5, an active reference with one verified sentence and "The fee is 99, and nothing checks it.":

| Page | No inventory | With an inventory |
|---|---|---|
| Active reference, one unverified paragraph | exit 1 | exit 0, page `verified` |
| Active guide, an untagged command fence and an inline `git push --force` | exit 1, 2 violations | exit 0, page `verified` |

Once a repository has an inventory, a Markdown-only pull request can add a false sentence to an active reference and
the report still says `verified` (probe B1b). The README says to omit the setting "to keep the v0.1 check selection",
but not that setting it removes two rules, and the comment at `:1709` says the inventory "adds obligations, it never
removes this one" of `DOCS-current` alone. **Fix:** keep both rules for `current` pages with an inventory too. If the
loss is intended, the owner should decide it, the README should name both rules, and the page line should read
`claims passed`, not `verified`.

**M2. An active page leaves its checks by changing its type.** `tools/docs-kit/schema.ts:77-86` (`checkKind`) maps a
registered type, and `architecture`, `use-case`, `security` or `register` without `describes`, to `record`;
`standard.ts:308` then finds nothing to hold. In 0.1.1 every `current` page had a mechanism behind it. Probes A3, A4,
A12c: a current reference whose code changed becomes `type: architecture`, loses `describes`, and says "The limit is
99." `check` exits 0 and `scope` exits 0 with the page no longer in scope. Without an inventory, a `verified-by` marker
on such a page may name a test that does not exist (A5). The published site then prints "the Docs Standard check
passed ... this page's `lifecycle: active` included" (`scripts/brain-site-pages.mjs:1227`) for a page on which nothing
was checked. The README documents the mapping, so this is a design gap, not a coding error.

**Fix:** (a) `scope` reports a page that was current at the base and maps to `record` at the head, or that lost a
`describes` path, and requires its `docs-confirmed:` line. (b) `check` prints each active page that no check holds, and
the site says "no check holds this page". (c) `verified-by` markers are read on every live page, whatever its type.

**M3. Removed claims are not reported.** Nothing in `scope.ts` reads the inventory. Each of these pull requests passes
`scope`, `check --junit` and `evidence`, and no line mentions the lost claim: claim and marker removed together while
the sentence becomes false (B1), `standard.inventory` pointed at an empty file (B3), and the page moved out of the page
set with its claims (B4). Removing the setting alone makes `check --junit` exit 2 (B2), which is good, but a consumer
with static claims only runs plain `check`, which passes (B8). B3 and B4 edit the gated config; **B1 does not**.

**Fix,** which also answers area 2's question: on a pull request `scope` reads the inventory named by the base's config
at the merge base and the one at the head. It lists every claim that is gone and fails unless the body holds one exact
line for it, such as `docs-claim-removed: <page> <check> <target>`. It fails when `standard.inventory` is removed, and
it treats a claimed page that left the page set as a removed claim. C3 should name the inventory file and the rulings
log.

**M4. Migrating a page counts as updating it.** `tools/docs-kit/scope.ts:68-77` (`contentOf`) ignores the `status` and
`lifecycle` lines, but not `kind` becoming `type`, nor an ADR's new `status` line beside its `lifecycle`. The rule of
issue #269, that a cosmetic edit does not count, is lost on exactly the pull requests that migrate pages.

| Code a page describes changed, and the page | `scope` |
|---|---|
| is untouched (A12) | exit 1 |
| was only rewritten by `fix --to v0.2 --write` (A12b) | **exit 0** |
| went from v0.1 `current` to v0.1 `draft` (G3) | exit 1 |
| went from v0.2 `active` to v0.2 `draft` (G3) | exit 1 |
| went from v0.1 `current` to v0.2 `draft` (G3) | **exit 0** |

**Fix:** compare the two pages after normalizing them: blank `kind`, `type`, `status` and `lifecycle`, for front matter
and for fields-file entries (`entryContent`, `:115`). A real change of type is then caught by M2's rule. Until it is
fixed, a migration pull request changes no code that its pages describe.

**M5. The inventory cannot run in the order the README requires.** C2 and "Vendor it", step 6, put `check` before any
repository code runs, so that a test cannot rewrite a page first. With one claim that needs evidence, `check` fails
there ("no JUnit evidence", B6), and the inventory section says "Run the repository's tests first" without the
clean-checkout proof. A consumer who moves `check` after the tests loses C2. Probe G5: a page with an undeclared marker
fails (exit 1); when a test file rewrites the page during the run, `check --junit` exits 0 while `git status` shows the
page modified. **Fix:** plain `check` before the tests reports claims that need evidence as pending and fails on
everything else; `check --junit` runs after the clean-checkout proof, beside `evidence`. Write that order into C2, step
6 and the inventory section, and make an output with pending claims never say `verified`.

### Low

**L1. The rulings log can be edited after its setting is removed.** `scope.ts:330-337` covers removal and edits in one
pull request (D2, D3 and D3d fail as they should). Across three it does not: remove the setting, edit R1, set it again;
`scope` exits 0 each time and prints nothing about the log (D4). The first and third edit the gated config, hence low.
**Fix:** `scope` fails when a base setting is gone at the head, and always prints one line for the rulings log, as it
does for the decisions log.

**L2. `fix --write` can stop half way.** `fix.ts:48-78` plans and writes page by page. Invalid UTF-8 in the second of
three pages leaves the first written, the third and the fields file not, and prints only the error, not what was
written (E6). A write that fails part way leaves a cut page: 300,096 bytes became 102,400 (E7, a file size limit
standing in for a full disk). Git recovers committed text only. **Fix:** plan and read every page before the first
write, write to a new file in the same folder and rename it, and print each page as it is written.

**L3. `fix --write` can be raced out of the repository.** The link check (`:50`) and the write (`:75`) are two steps on
a path. With a second process swapping a page folder for a link, files outside were written in 5 of 12 runs (E9). That
process already has the user's rights, so nothing is gained. A hard link to an outside file is also written through
(E4); git never creates one. L2's rename closes the hard link and narrows the race. The README can say that `fix` runs
on a tree nobody else is changing.

**L4. `fix --write` changes unrelated data in the fields file.** The README says unrelated fields are preserved. Probe
E8: `12345678901234567890` became `12345678901234567000`, `1.0` became `1`, number-like keys moved first, and an invalid
byte became U+FFFD without a message, which pages are protected from (`:69`). **Fix:** refuse invalid UTF-8, and refuse
a file whose values do not survive the rewrite, or replace only the two keys in the text.

**L5. `standard.types` accepts the kit's own words.** `decision` and `record` are accepted as extra types
(`config.ts:236-241`). A page with `type: decision` and `lifecycle: active` then passes with no `enforced_by`, while
`kind: decision` and `type: adr` fail (A6). **Fix:** reserve the v0.1 kinds, `record` and the lifecycle, status and
form values.

**L6. An accepted ADR can avoid enforcement with `lifecycle: draft`.** `status: accepted` with `draft` or `archived`
and no `enforced_by` passes (A7, A7b); with `active` it fails. A reader sees "accepted". **Fix:** refuse `accepted`
with `draft`; print accepted ADRs that nothing enforces.

**L7. Page names reach the log unescaped.** `inventory.ts:100` prints every page name, and a file name may hold a line
break, so a page named `a<newline>::warning::...` starts a workflow command in a passing run (C7). In 0.1.1 that needed
a violation on the page. The job has no secret (C2), so this can only forge annotations. **Fix:** `logSafe` on every
file name and message that `docsReport` prints, or refuse control characters in page names.

**L8. `describes: []` satisfies the rule that a reference names its paths** (`standard.ts:380`). The page passes and no
code change ever asks for it (A8). Kit 0.1.1 does the same. **Fix:** count the entries, not the characters.

**L9. A long ruling row is slow.** The pattern for the words (`rulings.ts:52`) is quadratic when the closing quote is
missing: 20,000, 40,000 and 80,000 characters took 0.7, 2.1 and 6.1 s (D11). It costs only the author's own job.
**Fix:** test the first and last character and that the rest is not blank.

**L10. Smaller gaps between the README and the code.** A contract page's required claim may be `describes`, with no
diagram on the page (B7). `rulings: [R99]` on a v0.1 page is neither checked nor refused, though the README says any
other type is refused (D10). `fix` turns a superseded page without a successor, which fails today, into an archived
page that passes (E10); it should be skipped and listed.

## 3. The six areas

1. **Vocabulary.** M2, M4, L5, L6, L8. Sound: `kind` with `lifecycle`, an empty or list-valued `type`, a wrong case, a
   duplicate key and v0.2 `type` with v0.1 `status: current` all fail, in front matter and in the fields file (A9, A11).
   `reference`, `guide`, `contract`, `illustration` and `working-paper` get the findings of their v0.1 kind (A1, A2 and
   the kit's own mapping test). An ADR that is `rejected` but `active` still needs enforcement (A7d).
2. **Inventory as a guard.** M1, M3, M5, L10. Sound: an undeclared marker, a missing target, page or file, a duplicate
   key or claim, and an inventory that is a link or sits behind a linked folder all fail (C8 and the kit's tests).
3. **Evidence binding.** No finding. `check --junit` uses the same `boundOutcomes` as `evidence`. A Python report
   naming the Node test of a claim, and a Node report naming a Python test, are refused and fail the run (C1, C2). A
   test of the same title in another file does not vouch (C9). Two limits to know: the binding is "a `.py` file or
   not", so a plugin's `extraTests` form is vouched for by any `--junit` report (G4), and `evidence` alone does not read
   claims on pages other than guides and references, so a failing test behind such a claim is caught only by
   `check --junit` (C6).
4. **Rulings log.** H1, L1, L9. Sound: traversal, `.git` in any case and links are refused; the base config is read
   from git at the merge base, validated again, and a bad one stops the step (D3e, D8).
5. **`fix --write`.** L2, L3, L4. Sound: a linked page, a linked parent folder, a linked `docs`, and a fields file that
   is a link or behind one are skipped or refused with the outside file unchanged (E1 to E3b). BOM, CRLF, mixed line
   ends, a real U+FFFD, a missing final line break and the file mode are kept (E5).
6. **Config.** L5 only. 46 values for `inventory` and `rulings`: the only accepted one is a name starting with `-`,
   which is safe because git gets paths after `--` or as `<commit>:<path>`. Malformed `types` are refused.

## 4. Probes

Sources are kept with this review's working files, not in the repository; each finding above has what is needed to
repeat it.

| # | What ran | Result |
|---|---|---|
| T | the kit's tests; `lock check` | 105 tests, 104 pass, 1 skipped (root-owned Node, as in the 0.1.1 review); 0 problems for 27 files |
| A | 34 pages in both vocabularies, 5 sidecar entries, 4 pull requests | M2, M4, L5, L6, L8 |
| B | 6 pull requests through `scope`, `check --junit` and `evidence`; 8 further checks | M1, M3, M5, L10 |
| C | forged, crossed and empty reports, page names, linked inventories | binding holds; L7 |
| D | 15 pull requests against a rulings log, a sequence of three, references, long rows | H1, L1, L9, L10 |
| E | links, hard link, encodings, invalid UTF-8, a cut write, a folder race, the fields file | L2, L3, L4, L10 |
| F | 46 path values, 3 file suffixes, 3 wrong files, 19 `types` values | L5 |
| G | the visible rewrite of a ruling, the decisions log, demotions, `extraTests`, a test that edits a page | H1, M4, M5 |
| O | A8, C7 and G2 on kit 0.1.1 (`70bab37`) | A8 and G2 are older; C7 needed a violation |
| R | the `ci.yml` check job's repository steps at the head, with the hash-checked TypeScript 6.0.3 | every step exit 0; 928 tests, 927 pass, 1 skipped; `evidence` 0 problems for 19 named tests, 8 steps, 361 markers, 40 scenarios |

`report` and `scope` on this repository print the same with kit 0.1.1 and 0.2.0-pre apart from the version line.

## 5. Consumer conditions

C1 to C12 stand. Until a fix lands, or as a rule after it:

- **C2 (amend).** `check --junit` runs after the clean-checkout proof, never between the tests and the proof (M5).
- **C3 (amend).** The inventory file and the rulings log are gated like the config (H1, M3).
- **C13 (new).** A pull request that migrates pages to v0.2 changes nothing those pages describe (M4), and its reviewer
  compares every page's checks before and after (M2).
- **C14 (new).** A consumer sets `standard.inventory` or `standard.rulings` only on a kit with the fixes of H1, M1, M3
  and M5. Version 0.2.0 without either setting still needs M2 and M4 fixed.

## 6. Could not verify

- The secret scan, the pinned downloads and the `dotnet`, `jdk` and `project-brain` jobs of `ci.yml`, which need the
  network and do not touch the kit. They run on this review's own pull request.
- `scope` ran on the last merged change and on fixtures, not on a pull request event written by GitHub.
- Windows, beyond reading the code.
- Whether a plugin's whole-page generator and `fix --write` disagree on a page that both write. This repository's
  generated pages are still v0.1.

## Sources

- This repository at `f61b242`: `tools/docs-kit/`, `.github/workflows/ci.yml`, `scripts/brain-site-pages.mjs`,
  [docs-kit-review.md](docs-kit-review.md), [docs-kit-review-0.1.1.md](docs-kit-review-0.1.1.md) and
  [docs-kit-review-0.2.0-changes.md](docs-kit-review-0.2.0-changes.md); `70bab37` for kit 0.1.1.
- Docker `node:24.22.3`, digest `sha256:49f7adaf9f1574bc45c20ea317139b39a59d7e758d0e93745e112fd85cb42623`.
- [CommonMark 0.31.2, HTML blocks](https://spec.commonmark.org/0.31.2/#html-blocks) and
  [GitHub Flavored Markdown, tables](https://github.github.com/gfm/#tables-extension-); GitHub's Markdown API for the
  rendering of probe G1.
