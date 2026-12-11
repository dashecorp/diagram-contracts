---
title: Scenarios
kind: reference
status: current
owner: lead
describes: [apps]
---

# Scenarios

A statement a test holds. <!-- verified-by: tools/verify/x.test.ts > passes -->

## Scenarios the port must reproduce

<!-- doc:check=scenario-table -->

| # | Scenario | Expected in the port |
|---|---|---|
| S1 | One | A pipe `\|` stays in its cell |
| S2 | Two | Held |
| S3 | Three | Held |
| S4 | Four | Not tested yet |

## Covered by

<!-- generated:scenario-coverage -->
| Scenario | Test title | Node test | C# test |
|---|---|---|---|
| **S1** | S1: one scenario | `apps/node/test/scenarios.test.ts` | `apps/dotnet/tests/Library.Tests/ScenarioTests.cs` |
| **S1** | S1/S2: two scenarios | `apps/node/test/scenarios.test.ts` | none |
| **S2** | S1/S2: two scenarios | `apps/node/test/scenarios.test.ts` | none |
| **S2** | F1/S2-S3: a range of scenarios after a finding | `apps/node/test/scenarios.test.ts` | none |
| **S2** | S2: another test of one scenario | `apps/node/test/scenarios.test.ts` | none |
| **S3** | F1/S2-S3: a range of scenarios after a finding | `apps/node/test/scenarios.test.ts` | none |
| **S3** | S3/R1: a C# test only | none | `apps/dotnet/tests/Library.Tests/ScenarioTests.cs` |
| **S4** | none | none | none |
<!-- /generated:scenario-coverage -->
