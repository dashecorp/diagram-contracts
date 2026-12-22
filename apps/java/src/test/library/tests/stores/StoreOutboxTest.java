package library.tests.stores;

import java.util.HashMap;
import java.util.List;
import java.util.Map;
import library.catalogue.CatalogueDatabase;
import library.commons.DomainEvent;
import library.commons.Events;
import library.commons.OutboxEntry;
import library.commons.OutboxRow;
import library.commons.OutboxStore;
import library.commons.PublisherIdentity;
import org.junit.jupiter.api.Assertions;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

// The SQLite outbox store, reached through the catalogue's own ports (docs/architecture/faces.md#commons: the SQLite
// adapters are tested through the modules that use them, D106 and D124). Every test cites the rule it enforces, in
// docs/runtime.md#the-stores-held-to-one-contract unless it names another section. Each test opens its own in-memory
// database and closes it with try-with-resources, because the tests may not use lifecycle hooks.
final class StoreOutboxTest {

    // Doc: due() returns the unsent rows in append order; docs/architecture/faces.md#java-names: a row has its seq.
    @Test
    @DisplayName("SQLite catalogue outbox: append order is due() order")
    void sqliteCatalogueOutboxAppendOrderIsDueOrder() {
        try (CatalogueDatabase database = CatalogueDatabase.openInMemory()) {
            OutboxStore outbox = database.ports().outbox();
            outbox.append(StoreSamples.entry("first"));
            outbox.append(StoreSamples.entry("second"));
            outbox.append(StoreSamples.entry("third"));

            List<OutboxRow> rows = outbox.due(0L);

            Assertions.assertEquals(List.of("first", "second", "third"), StoreSamples.ids(rows));
            Assertions.assertTrue(rows.get(0).seq() < rows.get(1).seq());
            Assertions.assertTrue(rows.get(1).seq() < rows.get(2).seq());
        }
    }

    // Doc: docs/runtime.md#event-delivery: the outbox row holds the event and its publisher;
    // docs/architecture/events.md#envelope-rules: a payload value is text, a whole number within plus or minus
    // 2^53 - 1, or null; docs/architecture/faces.md#java-names: a payload's whole number is a Long, and a row is
    // OutboxRow(seq, event, publisher, attempts), with no attempt for a handler that never failed.
    @Test
    @DisplayName("SQLite catalogue outbox: a due row holds the event and the publisher that were appended")
    void sqliteCatalogueOutboxADueRowHoldsTheEventAndThePublisherThatWereAppended() {
        try (CatalogueDatabase database = CatalogueDatabase.openInMemory()) {
            OutboxStore outbox = database.ports().outbox();
            Map<String, Object> payload = new HashMap<>();
            // Characters outside ASCII are built at run time, as the commons tests do, so no constant holds one.
            String accented = String.valueOf((char) 0x00E9);
            String ideograph = String.valueOf((char) 0x6F22);
            String books = new String(Character.toChars(0x1F4DA));
            payload.put(
                "title",
                "It's a \"quoted\" \\ title,\n\twith caf" + accented + " " + ideograph + " " + books
                    + " and {\"json\": [1, null]}");
            payload.put("empty", "");
            payload.put("largest", Events.MAX_SAFE_INTEGER);
            payload.put("smallest", -Events.MAX_SAFE_INTEGER);
            payload.put("zero", 0L);
            payload.put("nothing", null);
            DomainEvent caused = Events.newEvent(
                "BookInstanceAddedToCatalogue", "book-7", payload, "event-7", 1_766_400_000_000L, "correlation-7", "cause-7");
            DomainEvent uncaused = Events.newEvent(
                "BookInstanceAddedToCatalogue", "book-8", Map.of("isbn", "123456789X"), "event-8", 1L, "event-8", null);
            PublisherIdentity other = new PublisherIdentity("catalogue", "another-component");

            OutboxRow first = outbox.append(new OutboxEntry(caused, StoreSamples.CATALOGUE));
            OutboxRow second = outbox.append(new OutboxEntry(uncaused, other));

            List<OutboxRow> rows = outbox.due(0L);
            Assertions.assertEquals(2, rows.size());
            Assertions.assertEquals(payload, rows.get(0).event().payload());
            Assertions.assertEquals(caused, rows.get(0).event());
            Assertions.assertEquals(StoreSamples.CATALOGUE, rows.get(0).publisher());
            Assertions.assertEquals(Map.of(), rows.get(0).attempts());
            Assertions.assertEquals(uncaused, rows.get(1).event());
            Assertions.assertNull(rows.get(1).event().causationId());
            Assertions.assertEquals(other, rows.get(1).publisher());
            Assertions.assertEquals(first, rows.get(0));
            Assertions.assertEquals(second, rows.get(1));
        }
    }

    // Doc: due() skips a sent row.
    @Test
    @DisplayName("SQLite catalogue outbox: due() skips a sent row")
    void sqliteCatalogueOutboxDueSkipsASentRow() {
        try (CatalogueDatabase database = CatalogueDatabase.openInMemory()) {
            OutboxStore outbox = database.ports().outbox();
            outbox.append(StoreSamples.entry("sent-row"));
            outbox.append(StoreSamples.entry("pending-row"));

            outbox.markSent("sent-row");

            Assertions.assertEquals(List.of("pending-row"), StoreSamples.ids(outbox.due(0L)));
        }
    }

    // Doc: due() skips a dead-lettered row.
    @Test
    @DisplayName("SQLite catalogue outbox: due() skips a dead-lettered row")
    void sqliteCatalogueOutboxDueSkipsADeadLetteredRow() {
        try (CatalogueDatabase database = CatalogueDatabase.openInMemory()) {
            OutboxStore outbox = database.ports().outbox();
            outbox.append(StoreSamples.entry("dead-row", "aggregate-dead"));
            outbox.append(StoreSamples.entry("live-row", "aggregate-live"));

            outbox.deadLetter("dead-row", "handler", new IllegalStateException("permanent"), 1);

            Assertions.assertEquals(List.of("live-row"), StoreSamples.ids(outbox.due(0L)));
        }
    }

    // Doc: due() skips every row of a held aggregate; docs/runtime.md#event-delivery: a dead letter holds the
    // aggregate that published the event, so a row appended later for that aggregate stays unsent too.
    @Test
    @DisplayName("SQLite catalogue outbox: due() skips every row of a held aggregate")
    void sqliteCatalogueOutboxDueSkipsEveryRowOfAHeldAggregate() {
        try (CatalogueDatabase database = CatalogueDatabase.openInMemory()) {
            OutboxStore outbox = database.ports().outbox();
            outbox.append(StoreSamples.entry("held-1", "aggregate-held"));
            outbox.append(StoreSamples.entry("held-2", "aggregate-held"));
            outbox.append(StoreSamples.entry("other-1", "aggregate-other"));

            outbox.deadLetter("held-1", "handler", new IllegalStateException("permanent"), 1);

            Assertions.assertEquals(List.of("other-1"), StoreSamples.ids(outbox.due(0L)));

            outbox.append(StoreSamples.entry("held-3", "aggregate-held"));
            Assertions.assertEquals(List.of("other-1"), StoreSamples.ids(outbox.due(0L)));
        }
    }

    // Doc: docs/runtime.md#sqlite-adapters: a dead letter also holds the earlier rows of its aggregate.
    @Test
    @DisplayName("SQLite catalogue outbox: a later dead letter holds an earlier row of its aggregate")
    void sqliteCatalogueOutboxALaterDeadLetterHoldsAnEarlierRowOfItsAggregate() {
        try (CatalogueDatabase database = CatalogueDatabase.openInMemory()) {
            OutboxStore outbox = database.ports().outbox();
            outbox.append(StoreSamples.entry("earlier", "aggregate-held"));
            outbox.append(StoreSamples.entry("later", "aggregate-held"));
            outbox.append(StoreSamples.entry("other", "aggregate-other"));

            outbox.deadLetter("later", "handler", new IllegalStateException("permanent"), 1);

            Assertions.assertEquals(List.of("other"), StoreSamples.ids(outbox.due(0L)));
        }
    }

    // Doc: due() skips a row waiting for its next attempt together with the later rows of its aggregate; when the
    // time has come, the rows are due again in append order.
    @Test
    @DisplayName("SQLite catalogue outbox: due() skips a backoff row and the later rows of its aggregate")
    void sqliteCatalogueOutboxDueSkipsABackoffRowAndTheLaterRowsOfItsAggregate() {
        try (CatalogueDatabase database = CatalogueDatabase.openInMemory()) {
            OutboxStore outbox = database.ports().outbox();
            outbox.append(StoreSamples.entry("retry-1", "aggregate-a"));
            outbox.append(StoreSamples.entry("retry-2", "aggregate-a"));
            outbox.append(StoreSamples.entry("other-1", "aggregate-b"));

            outbox.failed("retry-1", "handler", new IllegalStateException("temporary"), 1, 100L);

            Assertions.assertEquals(List.of("other-1"), StoreSamples.ids(outbox.due(0L)));
            Assertions.assertEquals(List.of("other-1"), StoreSamples.ids(outbox.due(99L)));
            Assertions.assertEquals(List.of("retry-1", "retry-2", "other-1"), StoreSamples.ids(outbox.due(100L)));
        }
    }

    // Doc: a row is due again at exactly the next attempt time that failed() was given, not after it.
    @Test
    @DisplayName("SQLite catalogue outbox: a row is due again at exactly nextAttemptAt")
    void sqliteCatalogueOutboxARowIsDueAgainAtExactlyNextAttemptAt() {
        try (CatalogueDatabase database = CatalogueDatabase.openInMemory()) {
            OutboxStore outbox = database.ports().outbox();
            outbox.append(StoreSamples.entry("retry", "aggregate-a"));

            outbox.failed("retry", "handler", new IllegalStateException("temporary"), 1, 50L);

            Assertions.assertEquals(List.of(), StoreSamples.ids(outbox.due(49L)));
            Assertions.assertEquals(List.of("retry"), StoreSamples.ids(outbox.due(50L)));
        }
    }

    // Doc: docs/runtime.md#event-delivery: backoff is per row: the row is due again at the latest next attempt of its
    // failing handlers, whichever failure was recorded last.
    @Test
    @DisplayName("SQLite catalogue outbox: a row with two failing handlers is due at the later of their next attempts")
    void sqliteCatalogueOutboxARowWithTwoFailingHandlersIsDueAtTheLaterOfTheirNextAttempts() {
        try (CatalogueDatabase database = CatalogueDatabase.openInMemory()) {
            OutboxStore outbox = database.ports().outbox();
            outbox.append(StoreSamples.entry("two-handlers", "aggregate-two"));

            outbox.failed("two-handlers", "handler-slow", new IllegalStateException("temporary"), 3, 400L);
            outbox.failed("two-handlers", "handler-fast", new IllegalStateException("temporary"), 1, 100L);

            Assertions.assertEquals(List.of(), StoreSamples.ids(outbox.due(100L)));
            Assertions.assertEquals(List.of(), StoreSamples.ids(outbox.due(399L)));
            Assertions.assertEquals(List.of("two-handlers"), StoreSamples.ids(outbox.due(400L)));
        }
    }

    // Doc: a row's attempts has one entry for each handler that has failed, holding that handler's latest attempt
    // number, and none for a handler that never failed.
    @Test
    @DisplayName("SQLite catalogue outbox: failed() attempts appear in the due row's attempts")
    void sqliteCatalogueOutboxFailedAttemptsAppearInTheDueRowsAttempts() {
        try (CatalogueDatabase database = CatalogueDatabase.openInMemory()) {
            OutboxStore outbox = database.ports().outbox();
            outbox.append(StoreSamples.entry("retry", "aggregate-a"));

            outbox.failed("retry", "handler-1", new IllegalStateException("temporary"), 1, 0L);
            outbox.failed("retry", "handler-2", new IllegalStateException("temporary"), 3, 0L);
            outbox.failed("retry", "handler-1", new IllegalStateException("temporary"), 2, 0L);

            List<OutboxRow> rows = outbox.due(0L);
            Assertions.assertEquals(List.of("retry"), StoreSamples.ids(rows));
            Assertions.assertEquals(Map.of("handler-1", 2, "handler-2", 3), rows.get(0).attempts());
        }
    }

    // Doc: due() skips a dead-lettered row and every row of its aggregate, and no row of another aggregate.
    @Test
    @DisplayName("SQLite catalogue outbox: deadLetter() stops the row and holds only its aggregate")
    void sqliteCatalogueOutboxDeadLetterStopsTheRowAndHoldsOnlyItsAggregate() {
        try (CatalogueDatabase database = CatalogueDatabase.openInMemory()) {
            OutboxStore outbox = database.ports().outbox();
            outbox.append(StoreSamples.entry("dead-row", "aggregate-dead"));
            outbox.append(StoreSamples.entry("later-row", "aggregate-dead"));
            outbox.append(StoreSamples.entry("other-row", "aggregate-other"));

            outbox.deadLetter("dead-row", "handler", new IllegalStateException("permanent"), 2);

            Assertions.assertEquals(List.of("other-row"), StoreSamples.ids(outbox.due(0L)));
            Assertions.assertEquals(List.of("other-row"), StoreSamples.ids(outbox.due(Events.MAX_SAFE_INTEGER)));
        }
    }

    // Doc: docs/runtime.md#sqlite-adapters: the SQLite outbox refuses a second row with the same eventId, naming the
    // event; the first row stays.
    @Test
    @DisplayName("SQLite catalogue outbox: a duplicate append names the event")
    void sqliteCatalogueOutboxADuplicateAppendNamesTheEvent() {
        try (CatalogueDatabase database = CatalogueDatabase.openInMemory()) {
            OutboxStore outbox = database.ports().outbox();
            outbox.append(StoreSamples.entry("event-appended-twice", "aggregate-a"));

            RuntimeException refused = Assertions.assertThrows(
                RuntimeException.class, () -> outbox.append(StoreSamples.entry("event-appended-twice", "aggregate-b")));

            Assertions.assertTrue(refused.getMessage().contains("event-appended-twice"), refused.getMessage());
            List<OutboxRow> rows = outbox.due(0L);
            Assertions.assertEquals(List.of("event-appended-twice"), StoreSamples.ids(rows));
            Assertions.assertEquals("aggregate-a", rows.get(0).event().aggregateId());
        }
    }

    // Doc: an unknown eventId throws in markSent, failed and deadLetter; the known row is left as it was.
    @Test
    @DisplayName("SQLite catalogue outbox: unknown eventIds throw in markSent, failed and deadLetter")
    void sqliteCatalogueOutboxUnknownEventIdsThrowInMarkSentFailedAndDeadLetter() {
        try (CatalogueDatabase database = CatalogueDatabase.openInMemory()) {
            OutboxStore outbox = database.ports().outbox();
            outbox.append(StoreSamples.entry("known"));

            Assertions.assertThrows(RuntimeException.class, () -> outbox.markSent("missing"));
            Assertions.assertThrows(
                RuntimeException.class,
                () -> outbox.failed("missing", "handler", new IllegalStateException("x"), 1, 0L));
            Assertions.assertThrows(
                RuntimeException.class,
                () -> outbox.deadLetter("missing", "handler", new IllegalStateException("x"), 1));

            List<OutboxRow> rows = outbox.due(0L);
            Assertions.assertEquals(List.of("known"), StoreSamples.ids(rows));
            Assertions.assertEquals(Map.of(), rows.get(0).attempts());
        }
    }
}
