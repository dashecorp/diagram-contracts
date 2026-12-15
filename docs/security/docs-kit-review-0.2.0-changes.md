---
title: "Docs kit 0.2.0: changes since the 0.1.1 re-review, for the next re-review"
kind: working-paper
status: draft
owner: lead
date: 2026-12-15
purpose: "Issue #331: what the independent re-review of kit 0.2.0 must cover before any consumer vendors or re-pins it"
---

# Docs kit 0.2.0: changes since the 0.1.1 re-review, for the next re-review

The 0.1.1 re-review ([docs-kit-review-0.1.1.md](docs-kit-review-0.1.1.md)) approved kit 0.1.1 with conditions. Kit
0.2.0 adds the Docs Standard v0.2 vocabulary, a check inventory, an owner rulings log and a command that rewrites
pages. It starts no new program. Like 0.1.1 it needs an independent re-review, by a model other than the authors'
(the code was written by Codex, GPT-6.2-Astra, and corrected by Claude Opus 5.5), before any consumer vendors or
re-pins it. This page lists what changed and what that review must cover. It is not the review.

The changes are in PRs #332 (issue #328), #333 (#329) and #334 (#330, the code of #331), on version `0.2.0-pre`.

## What changed

- **v0.2 front matter** (`schema.ts`, `standard.ts`, `frontmatter.ts`, `config.ts`): `type`, `lifecycle`, `form`,
  `status` on an `adr` only, `audience`, `maintenance`, `compliance_refs`, and `standard.types` for extra record types.
  `normalizeFields` maps a v0.2 page onto the v0.1 kind and status every existing check reads. A page with `kind` is
  read as v0.1 even when it carries another `type`; `kind` with `lifecycle` fails.
- **Check inventory** (`inventory.ts`, `standard.ts`, `diagrams.ts`, `generated-blocks.ts`, `docs-kit.ts`):
  `standard.inventory` names a JSON file of claims. Both directions are checked; named tests and guide steps need
  passing JUnit evidence through `check --junit`. `DOCS-current` runs with or without an inventory. `DOCS-inventory`
  is a kit rule id but names an enforcement only where an inventory is configured.
- **Owner rulings log** (`rulings.ts`, `scope.ts`, `config.ts`): `standard.rulings` names a Markdown table. Rows are
  checked for shape and order; on a pull request the scope step holds them append-only, reading the merge base's
  config to find a moved or removed log.
- **`fix --to v0.2 [--write]`** (`fix.ts`, `docs-kit.ts`): the first kit command that rewrites existing pages and the
  fields JSON file in place.

## What the re-review must cover

1. **Bypass through the vocabulary.** Can a page escape a check it had under v0.1 by moving to v0.2, by registering
   its own type in `standard.types` (a registered type gets only the general page checks), by mixing keys, or through
   a fields-file page? Compare every v0.1 `notCurrent` and `describes` path with its v0.2 equivalent.
2. **The inventory as a guard.** Can a pull request switch a check off while CI stays green: remove a claim and its
   marker together, move a page out of the page set, point the inventory at another file, or remove
   `standard.inventory` from the config in the same change? What should the scope step require for a change to the
   inventory file or the setting?
3. **Evidence binding.** Is the JUnit evidence for a claim bound to the runner that ran it (the 0.1.1 high finding)?
   Can a report from one runner vouch for another runner's test through an inventory claim?
4. **The rulings log.** Path handling of `standard.rulings` (traversal, links, a path into `.git`), the base-config
   read in `scope.ts`, and whether removing the setting in one pull request lets rows be edited unseen.
5. **`fix --write` file safety.** Every write stays inside the repository: a page that is a link, a link in a parent
   folder, a fields file that is a link, a race between read and write, invalid UTF-8, CRLF and BOM bytes kept, and a
   partly written file after a failure.
6. **Config validation** of `types`, `inventory` and `rulings`: names, path normal form, and refusal of anything
   outside the repository.

Probes as in the 0.1.1 re-review: in a container with no network, with the kit's own tests and the `ci.yml` check job
run at the head.

## Release after the review

Fix what the review finds, cut `0.2.0` (version, lock, manifest, the starter's copy), then the pilots move one pull
request each: rig-term, dashe-website, then this repository's own pages with `fix --to v0.2`.
