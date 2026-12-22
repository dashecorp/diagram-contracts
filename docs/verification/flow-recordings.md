---
title: Reading a flow recording
kind: reference
status: current
owner: lead
describes: [tools/verify/flows.ts, tools/verify/engine/flows.ts, apps/node/src/commons/dispatcher.ts, apps/node/src/commons/flow-recorder.ts]
enforced_by: [DOCS-verified, DOCS-guide]
---

# Reading a flow recording

Each statement on this page ends with the test that asserts it (a `verified-by` marker, Docs Standard slice 4a); CI
fails when that test is missing or did not pass. <!-- verified-by: tools/verify/docs-standard.test.ts > slice 4a: DOCS-verified fails each broken reference fixture; the good current and draft references pass --> <!-- verified-by: tools/verify/docs-evidence.test.ts > slice 4a: a verified-by marker whose test failed, was skipped or did not run fails the evidence step -->

A flow's test starts a recording through the application (`recordFlow`), which writes one JSON object per message
to `<logs>/<app>/<flow>.jsonl`; G5 then reads each named app's directory. <!-- verified-by: apps/node/test/main.test.ts > G5/F5: recordFlow creates its flow's log empty at once, and empties it again when the flow is recorded again --> <!-- verified-by: tools/verify/configured-flows.test.ts > the standalone G5 command compares emitted files in the requested modes without installing TypeScript -->

| Key | Value |
|---|---|
| `flow` | The flow's name, which is also the log file's name | <!-- verified-by: tools/verify/flows.test.ts > G5: a log line that is not exactly one record fails at its line -->
| `seq` | The record's line in the log, from 1 | <!-- verified-by: tools/verify/flows.test.ts > G5: a log line that is not exactly one record fails at its line -->
| `sender`, `receiver` | A participant as the diagram names it, or `actor` for a call from outside the app; every diagram `actor X` is read as `actor` | <!-- verified-by: tools/verify/flows.test.ts > G5: the exact duplicate-hold recording passes (every diagram actor is "actor") -->
| `kind` | `call` for a diagram `->>` (the HTTP request too); `event` for a `-->>`, one record per delivery | <!-- verified-by: tools/verify/flows.test.ts > G5: the exact duplicate-hold recording passes (every diagram actor is "actor") --> <!-- verified-by: tools/verify/flows.test.ts > D41: full passes the HTTP place-on-hold log, and from-use-case fails it -->
| `name` | The message as the diagram writes it: `PlaceOnHold`, `POST /profiles/{patronId}/holds` | <!-- verified-by: tools/verify/flows.test.ts > D41: full passes the HTTP place-on-hold log, and from-use-case fails it -->
| `publication` | For an event, its id, shared by every delivery of one publication; `null` for a call | <!-- verified-by: tools/verify/flows.test.ts > G5: a log line that is not exactly one record fails at its line --> <!-- verified-by: tools/verify/flows.test.ts > D10: the receivers of one publication may be recorded in any order -->

One JSON object per line with exactly these keys (`FlowRecord` in `flows.ts`), for example
`{"flow":"place-on-hold","seq":4,"sender":"patron","receiver":"book","kind":"event","name":"BookPlacedOnHold","publication":"<event id>"}`.
A line that is not exactly that shape, including a `seq` that is not its line, fails at its line. <!-- verified-by: tools/verify/flows.test.ts > G5: a log line that is not exactly one record fails at its line -->

## How a recording is compared

- **The order across publications is part of the contract:** a delivery moved before a publication that the diagram
  puts first fails. <!-- verified-by: tools/verify/flows.test.ts > D10: a delivery reordered across publications fails -->
- **Order within one publication is not.** Consecutive `-->>` lines with the same sender and event name are one
  publication delivered to several handlers; they are compared as a set. <!-- verified-by: tools/verify/flows.test.ts > D10: the receivers of one publication may be recorded in any order -->
- **A receiver that repeats starts the next publication** (D12), and a publication delivered twice to one receiver is
  a difference, not two publications. <!-- verified-by: tools/verify/flows.test.ts > D12: a repeated receiver starts the next publication (fixture diagram) -->
- In `duplicate-hold`, the four `BookPlacedOnHold` lines are patron A's publication (to `book` and `dailysheet`, in
  any order), then patron B's, and B's may not start before A's is complete. <!-- verified-by: tools/verify/flows.test.ts > D12: B's publication starting before A's is complete fails --> <!-- verified-by: tools/verify/flows.test.ts > D10: the receivers of one publication may be recorded in any order -->
- **Calls compare in strict order:** two calls recorded in swapped order fail. <!-- verified-by: tools/verify/flows.test.ts > G5: two calls recorded in swapped order fail at the first, and only that difference is reported -->
- A call fails when only its sender, only its receiver or only its name differs from the diagram. <!-- verified-by: tools/verify/flows.test.ts > G5: a call that differs from the diagram only in its sender, only in its receiver or only in its name fails -->
- A missing event fails at its publication, a recording that stops early fails, and an extra event fails, after the
  last step or inside a publication. <!-- verified-by: tools/verify/flows.test.ts > G5: a missing event fails at its publication, and a recording that stops early fails --> <!-- verified-by: tools/verify/flows.test.ts > G5: an extra event fails, after the last step or inside a publication -->
- The comparison **stops at the first difference** and names the flow, the record, what the diagram expects (with its
  lines) and what was recorded; after it the two no longer line up. <!-- verified-by: tools/verify/flows.test.ts > G5: two calls recorded in swapped order fail at the first, and only that difference is reported -->
- **The comparer refuses B's publication starting before A's is complete**, and the `duplicate-hold` flow test also asserts the final state: A holds the book and B holds
  nothing. <!-- verified-by: tools/verify/flows.test.ts > D12: B's publication starting before A's is complete fails --> <!-- verified-by: apps/node/test/flows/duplicate-hold.test.ts > S18/S19/F2: after a stale-view duplicate, A holds the book, B holds nothing, and the sheet shows A active and B canceled -->
- Each pilot flow's Node test asserts the final state as well as the recording: a correct sequence can still end in
  the wrong state. <!-- verified-by: apps/node/test/flows/add-book-instance.test.ts > S3/F6: a copy added to the catalogue becomes available in lending at the branch it was added to --> <!-- verified-by: apps/node/test/flows/duplicate-hold.test.ts > S18/S19/F2: after a stale-view duplicate, A holds the book, B holds nothing, and the sheet shows A active and B canceled --> <!-- verified-by: apps/node/test/flows/place-on-hold.test.ts > S5/S16: a hold leaves the patron holding it, the book on hold by that patron, and the sheet showing it active -->
- **Modes** (D41): `full` compares from the HTTP request on and fails a recording that starts at the use case;
  `from-use-case` starts at the use case the endpoint would call, for recordings that begin there. <!-- verified-by: tools/verify/flows.test.ts > D41: full passes the HTTP place-on-hold log, and from-use-case fails it --> <!-- verified-by: tools/verify/flows.test.ts > D41: from-use-case passes a C#-shaped place-on-hold log, and full fails it -->

## The command

CI runs G5 once per app, after that app's tests, each in `full` mode: in the check job for Node, in the dotnet job
for C# and in the jdk job for Java. <!-- verified-by: tools/verify/docs-standard.test.ts > slice 4a: flow-recordings.md is a current reference: its commands are the three G5 lines ci.yml runs -->

```sh doc:ci job=check
node --disallow-code-generation-from-strings tools/verify/flows.ts --logs <logs> --app node=full
```

```sh doc:ci job=dotnet
node --disallow-code-generation-from-strings tools/verify/flows.ts --logs <logs> --app dotnet=full
```

```sh doc:ci job=jdk
node --disallow-code-generation-from-strings tools/verify/flows.ts --logs <logs> --app java=full
```

- The command line takes `--logs` once, each app once with its mode, and `--report` at most once. <!-- verified-by: tools/verify/flows.test.ts > G5: the command line takes --logs once, each app once with a mode, and the --report switch at most once -->
- For each app named, every log is compared with its diagram. An empty log ("records nothing"), a log whose flow no
  diagram names, a malformed log, a difference and a file that is not `<flow-name>.jsonl` each fail. <!-- verified-by: tools/verify/flows.test.ts > G5: an empty log, an unknown flow, a malformed log, a difference and a stray file each fail -->
- A pilot flow (`pilot: yes` in the flow's front matter) without a log fails. <!-- verified-by: tools/verify/flows.test.ts > G5: a pilot flow without a log fails -->
- Other flows without a log are counted, not failed. <!-- verified-by: tools/verify/flows.test.ts > G5: every pilot log matching its diagram passes, and a missing non-pilot log is only counted -->
- Each difference prints as `FLOWS <app> <flow>: ...`, then `design vs tests: <app> flows <tested>/<designed>`, where
  tested counts the designed flows that have a log (a log that differs is tested and fails). <!-- verified-by: tools/verify/flows.test.ts > G5: an empty log, an unknown flow, a malformed log, a difference and a stray file each fail -->
- A named app whose log directory does not exist prints `design vs tests: <app> flows 0/<designed>` and fails. <!-- verified-by: tools/verify/flows.test.ts > G5: an app named on the command line whose log directory does not exist fails -->
- The exit code is 1 on any failure and 0 when every named app passes. <!-- verified-by: tools/verify/configured-flows.test.ts > the standalone G5 command compares emitted files in the requested modes without installing TypeScript -->
- With `--report`, the command also prints, after its usual lines (which are unchanged) and for each app named, one
  `G5 <app> <flow>: <outcome>` line per designed flow (`matches the diagram`, `does not match the diagram` or
  `no log`), then `G5 <app> (<mode>): passed` or `G5 <app> (<mode>): failed`, the same verdict as the exit code. <!-- verified-by: tools/verify/flows.test.ts > G5: every pilot log matching its diagram passes, and a missing non-pilot log is only counted --> <!-- verified-by: tools/verify/flows.test.ts > G5: a pilot flow without a log fails --> <!-- verified-by: tools/verify/configured-flows.test.ts > the standalone G5 command compares emitted files in the requested modes without installing TypeScript -->
- An empty or malformed log counts as `does not match the diagram`. <!-- verified-by: tools/verify/flows.test.ts > G5: an empty log, an unknown flow, a malformed log, a difference and a stray file each fail -->
- The logs are written by app code, so they are read as untrusted: only a file named like a log is opened, a log
  over 1 MiB is refused unread, a link named like a log is not followed, a log that cannot be read fails its flow, a
  value holding a control character fails at its line, and a file name or a system message holding one is printed
  escaped, so no recorded text can start a line of the CI log. <!-- verified-by: tools/verify/configured-flows.test.ts > G5: the standalone command refuses an oversized log, a link and a control character without printing it raw --> <!-- verified-by: tools/verify/flows.test.ts > G5: a log line that is not exactly one record fails at its line --> <!-- verified-by: tools/verify/flows.test.ts > G5: only a name of the log form is opened, an unreadable log fails its flow, and a message is printed escaped -->

## How the evidence is produced

- An HTTP request on a route is recorded from the request on; a request on no route is not recorded. <!-- verified-by: apps/node/test/lending/patronprofile.test.ts > J07-3: only a request on a route is recorded, from the request on -->
- A call is recorded by the code that makes it, with the sender and the receiver the diagram names, and a delivery by
  the dispatcher with the publishing component as sender, the handler's component as receiver and the event's id as
  publication: each pilot flow's test holds the whole recording against its diagram. <!-- verified-by: apps/node/test/flows/add-book-instance.test.ts > S3/F6: a copy added to the catalogue becomes available in lending at the branch it was added to --> <!-- verified-by: apps/node/test/flows/place-on-hold.test.ts > S5/S16: a hold leaves the patron holding it, the book on hold by that patron, and the sheet showing it active --> <!-- verified-by: apps/node/test/flows/duplicate-hold.test.ts > S18/S19/F2: after a stale-view duplicate, A holds the book, B holds nothing, and the sheet shows A active and B canceled -->
- The dispatcher records a delivery before it invokes the handler, records it again on a retry, and
  records nothing for an event whose receipt already exists or that no handler takes. <!-- verified-by: apps/node/test/commons/dispatcher.test.ts > G5: the dispatcher records a delivery before its handler, again on a retry, and nothing for a held receipt or an unhandled event -->
- Starting a recording creates the flow's log empty, and starting it again empties it. <!-- verified-by: apps/node/test/main.test.ts > G5/F5: recordFlow creates its flow's log empty at once, and empties it again when the flow is recorded again -->
- A test file that reaches the flow log writer, or a file writer, fails G8. <!-- verified-by: tools/verify/g8-standards.test.ts > casts without a reason, unused exports (a same-named local and a test-only use do not count), skippable assertions, a test reaching the flow log writer and a test reaching a file writer each fail -->

- [flows](../architecture/flows/)
- [flows.test.ts](../../tools/verify/flows.test.ts)
