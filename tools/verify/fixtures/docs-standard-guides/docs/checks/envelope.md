---
title: Wrong envelopes
kind: guide
status: draft
owner: lead
describes: [tools]
---

# Wrong envelopes

```json doc:check=event-envelope
{
  "eventId": "evt-2",
  "type": "BookPlacedOnHold",
  "schemaVersion": 1,
  "occurredAt": 1850000000000,
  "aggregateId": "patron-7",
  "causationId": null,
  "payload": {}
}
```

```json doc:check=event-envelope
{
  "eventId": "evt-2",
  "type": "BookPlacedOnHold",
  "schemaVersion": 1,
  "occurredAt": "soon",
  "aggregateId": "patron-7",
  "causationId": 7,
  "correlationId": "request-9",
  "payload": []
}
```

```json doc:check=event-envelope
{
  "eventId": "evt-2",
  "type": "BookPlacedOnHold",
  "schemaVersion": 1,
  "occurredAt": 1850000000000,
  "aggregateId": "patron-7",
  "causationId": "evt-1",
  "correlationId": "request-9",
  "traceId": "t-1",
  "payload": {}
}
```

```json doc:check=event-envelope
{
  "eventId": "evt-2",
  "type": "BookTeleported",
  "schemaVersion": 2,
  "occurredAt": 1850000000000,
  "aggregateId": "patron-7",
  "causationId": null,
  "correlationId": "request-9",
  "payload": {}
}
```

```json doc:check=event-envelope
{ "eventId": "evt-2",
```

```json doc:check=event-envelope
{
  "eventId": "evt-2",
  "type": "BookPlacedOnHold",
  "schemaVersion": 1,
  "occurredAt": 1850000000000,
  "aggregateId": "patron-7",
  "causationId": null,
  "correlationId": "request-9",
  "payload": { "bookId": "copy-4" }
}
```

```json doc:check=event-envelope
{
  "eventId": "evt-2",
  "type": "BookPlacedOnHold",
  "schemaVersion": 1,
  "occurredAt": 1850000000000,
  "aggregateId": "patron-7",
  "causationId": null,
  "correlationId": "request-9",
  "payload": { "bookId": "copy-4", "patronID": "patron-7", "colour": "red" }
}
```

```json doc:check=event-envelope
{
  "eventId": "evt-3",
  "type": "BookDuplicateHoldFound",
  "schemaVersion": 1,
  "occurredAt": 1850000000000,
  "aggregateId": "copy-4",
  "causationId": "evt-2",
  "correlationId": "request-9",
  "payload": { "bookId": "copy-4" }
}
```
