package library.tests.stores;

import java.util.List;
import java.util.Map;
import library.commons.Bus;
import library.commons.DuplicateReceiptError;
import library.commons.Publisher;
import library.commons.ReceiptStore;
import library.lending.LendingDatabase;
import org.junit.jupiter.api.Assertions;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

// The receipt store of lending's database (docs/runtime.md#the-stores-held-to-one-contract and #event-delivery), a
// SQLite store that keeps a receipt for each (eventId, handlerId), reached through the database's own ports (D106,
// D126). Every test cites the rule it enforces.
final class LendingStoreReceiptsTest {

    // Doc: docs/runtime.md#event-delivery: each handler records a receipt keyed by (eventId, handlerId) in its own
    // module's receipt store; a repeat with an existing receipt is skipped. So has answers for that pair only.
    @Test
    @DisplayName("a receipt is there after record, for that event and that handler only")
    void aReceiptIsThereAfterRecordForThatEventAndThatHandlerOnly() {
        try (LendingDatabase database = LendingDatabase.openInMemory()) {
            ReceiptStore receipts = database.ports().receipts();
            Assertions.assertFalse(receipts.has("event-1", "book.on-placed-on-hold"));

            receipts.record("event-1", "book.on-placed-on-hold");

            Assertions.assertTrue(receipts.has("event-1", "book.on-placed-on-hold"));
            Assertions.assertFalse(receipts.has("event-2", "book.on-placed-on-hold"));
            Assertions.assertFalse(receipts.has("event-1", "dailysheet.on-placed-on-hold"));
        }
    }

    // Doc: docs/runtime.md#the-stores-held-to-one-contract: a second record of the same (eventId, handlerId) throws
    // DuplicateReceiptError and keeps the receipt; docs/architecture/faces.md#commons: the error names the event and
    // the handler.
    @Test
    @DisplayName("a second record of the same pair throws DuplicateReceiptError and keeps the receipt")
    void aSecondRecordOfTheSamePairThrowsDuplicateReceiptErrorAndKeepsTheReceipt() {
        try (LendingDatabase database = LendingDatabase.openInMemory()) {
            ReceiptStore receipts = database.ports().receipts();
            receipts.record("event-1", "book.on-placed-on-hold");

            DuplicateReceiptError thrown = Assertions.assertThrows(
                DuplicateReceiptError.class, () -> receipts.record("event-1", "book.on-placed-on-hold"));

            Assertions.assertEquals("event-1", thrown.eventId());
            Assertions.assertEquals("book.on-placed-on-hold", thrown.handlerId());
            Assertions.assertTrue(receipts.has("event-1", "book.on-placed-on-hold"));
            receipts.record("event-1", "dailysheet.on-placed-on-hold");
            receipts.record("event-2", "book.on-placed-on-hold");
            Assertions.assertTrue(receipts.has("event-1", "dailysheet.on-placed-on-hold"));
            Assertions.assertTrue(receipts.has("event-2", "book.on-placed-on-hold"));
        }
    }

    // Doc: docs/runtime.md#the-stores-held-to-one-contract: the SQLite store maps its primary-key error to
    // DuplicateReceiptError, and only that one. A receipt with no event id is refused by the table for another
    // reason, so it is a failure of the database, not a duplicate receipt, and nothing is recorded.
    @Test
    @DisplayName("a record the table refuses for another reason is not a duplicate receipt")
    void aRecordTheTableRefusesForAnotherReasonIsNotADuplicateReceipt() {
        try (LendingDatabase database = LendingDatabase.openInMemory()) {
            ReceiptStore receipts = database.ports().receipts();

            RuntimeException thrown = Assertions.assertThrows(
                RuntimeException.class, () -> receipts.record(null, "book.on-placed-on-hold"));

            Assertions.assertFalse(thrown instanceof DuplicateReceiptError, thrown.toString());
            Assertions.assertFalse(receipts.has("event-1", "book.on-placed-on-hold"));
        }
    }

    // Doc: docs/runtime.md#event-delivery: a handler records its receipt in the same transaction as its effects, so
    // a receipt recorded by work that fails is rolled back with it, and the work's own error reaches the caller.
    @Test
    @DisplayName("a receipt recorded in a transaction that fails is rolled back")
    void aReceiptRecordedInATransactionThatFailsIsRolledBack() {
        try (LendingDatabase database = LendingDatabase.openInMemory()) {
            ReceiptStore receipts = database.ports().receipts();
            IllegalStateException abort = new IllegalStateException("abort");

            IllegalStateException thrown = Assertions.assertThrows(
                IllegalStateException.class,
                () -> database.ports().transaction().run(() -> {
                    receipts.record("event-1", "book.on-placed-on-hold");
                    throw abort;
                }));

            Assertions.assertSame(abort, thrown);
            Assertions.assertFalse(receipts.has("event-1", "book.on-placed-on-hold"));
        }
    }

    // Doc: docs/runtime.md#event-delivery: if a receipt check still misses, recording the receipt fails with
    // DuplicateReceiptError and the handler's effects roll back. Here the effect is an event published in the same
    // transaction: it is not in the outbox afterwards, and the first receipt is still there.
    @Test
    @DisplayName("a duplicate receipt in a transaction rolls its effects back and keeps the first receipt")
    void aDuplicateReceiptInATransactionRollsItsEffectsBackAndKeepsTheFirstReceipt() {
        try (LendingDatabase database = LendingDatabase.openInMemory()) {
            Bus bus = LendingStoreSamples.sealedBus(database, Map.of());
            Publisher publisher = bus.publisherFor(LendingStoreSamples.LENDING, "patron");
            ReceiptStore receipts = database.ports().receipts();
            receipts.record("event-1", "book.on-placed-on-hold");

            Assertions.assertThrows(
                DuplicateReceiptError.class,
                () -> database.ports().transaction().run(() -> {
                    publisher.publish(LendingStoreSamples.placedOnHold("event-2"));
                    receipts.record("event-1", "book.on-placed-on-hold");
                }));

            Assertions.assertEquals(List.of(), StoreSamples.ids(database.ports().outbox().due(0L)));
            Assertions.assertTrue(receipts.has("event-1", "book.on-placed-on-hold"));
        }
    }
}
