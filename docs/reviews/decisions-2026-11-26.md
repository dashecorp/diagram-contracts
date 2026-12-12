---
title: "Decisions log: the mandate and the first review round, 2026-11-26"
kind: working-paper
status: historical
owner: lead
---

# Decisions log: the mandate and the first review round, 2026-11-26

Moved from the [decisions log](../decisions-log.md) when it became a current reference (issue #286), unchanged
except for the heading added above the mandate.

## The mandate

On 2026-11-26 the owner asked Claude to run independent reviews and to decide **acting as the
owner**. Claude takes review, design and fix-or-keep decisions; **spending, credentials,
infrastructure changes and approving third-party code stay with the owner**. Every row can be
overruled.

## Review round, 2026-11-26

Four independent reviewers read the drafts: an engineering-leader reviewer, a fact checker against
the Java source, a brevity reviewer, and Codex (twice). What changed as a result:

- **Corrected facts:** a rejected hold returns 500 in the original, not 200 (F7); the three
  failure events are never published (F1); the claim that Spock helper calls assert nothing was
  wrong and is dropped (F9 keeps the `ui` rules); a new finding, F13 (whitespace-only titles).
- **Contract gaps closed:** missing `patron --> catalogue` and `--> commons` edges, the module
  composition root, the `FindCheckedOutBook` port, initiating commands in the duplicate flow,
  `PatronCreated`.
- **Design fixes:** dedicated compensation command (D8); exact delivery and receipt rules (D9);
  flow comparison rules (D10); the race test split into a deterministic duplicate test and a real
  version-conflict test between two dispatchers; G4 enforced at runtime per owner, not only by
  scanning; a contract grammar; ADR 0006 for what gates cannot catch.
- **Tone:** future tense for everything not built; no audience-specific wording in the repo; one
  place for each repeated point; reading path cut to about 10 minutes.
