---
title: Writing a contract
kind: guide
status: current
owner: lead
describes: [tools/verify/contracts.ts, tools/verify/flows.ts, apps/node/src/commons/event.ts, apps/dotnet/src/Library.Commons/Event.cs, apps/dotnet/src/Library.Commons/OutboxJson.cs]
---

# Writing a contract

Give a contract a stable name, an owner, a version, and an example another implementation can test. Use the same names in the diagram, code and tests. Put the expected result beside the diagram. A sequence of messages alone cannot tell you who still holds the book.

## Names and versions

For a new portable contract, use a short identifier and positive integer, for example `place-hold/v1`. Record its owner and compatible inputs in its contract file. A breaking change gets a new version. Keep both versions readable while callers migrate, then retire the old one.

<!-- doc:check=contract-markers -->
This library's Mermaid reader already recognizes particular markers. A structural diagram carries a line such as `%% contract: modules`. A sequence diagram carries `%% contract: flow` and `%% test: place-on-hold`. The latter names the flow: it must equal the diagram file's name, and G5 compares the drawing with the log the tests record under that name. Keep the version in the surrounding document or wire envelope when the reader expects a fixed marker. [Module contract](architecture/modules.md) · [Place-on-hold contract](architecture/flows/place-on-hold.md)

## Event envelope

An event names its type and wire version separately. `BookPlacedOnHold/v1` on paper corresponds to `"type": "BookPlacedOnHold", "schemaVersion": 1` on the wire. The library stores occurrence time as Unix milliseconds, read from the clock its host injects.

```json doc:check=event-envelope
{
  "eventId": "evt-2",
  "type": "BookPlacedOnHold",
  "schemaVersion": 1,
  "occurredAt": 1850000000000,
  "aggregateId": "patron-7",
  "causationId": null,
  "correlationId": "request-9",
  "payload": { "patronId": "patron-7", "bookId": "copy-4" }
}
```

The example shows the whole envelope and an abbreviated payload: some of the event's payload fields, never one it does not have. Give each publication its own `eventId`. Carry the operation's `correlationId` through the whole chain. Set `causationId` to the `eventId` of the message that triggered the publication, or to null at the root, as in the example. A consumer must validate each payload field it reads before applying effects. Once a second version of an event exists, a consumer must check `schemaVersion` before it applies effects. [Envelope type](../apps/node/src/commons/event.ts) · [Publishers and handlers](architecture/events.md)

## Unknown fields

At an external trust boundary, reject an unrecognized input field or option and tell the caller where it failed. Within a module, a reader of a supported version must accept extra fields and validate the ones it consumes. A new required field or a changed meaning needs a migration. Exercise both cases in tests. [Runtime safety](adr/0006-runtime-safety.md) · [HTTP boundary tests](../apps/node/test/lending/patronprofile.test.ts)
