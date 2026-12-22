package library.tests.stores;

import java.util.ArrayList;
import java.util.List;
import library.catalogue.CatalogueDatabase;
import library.commons.OutboxStore;
import library.commons.OwnerSql;
import library.commons.Transaction;
import org.junit.jupiter.api.Assertions;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

// The SQLite transaction, reached through the catalogue's own ports (docs/architecture/faces.md#commons, D106 and
// D124). Every test cites the rule it enforces. What a transaction kept is read back through the outbox store of the
// same database.
final class StoreTransactionTest {

    // The outbox refuses a second row with the same eventId, so a copy of its own rows breaks the table's
    // uniqueness, and SQLite's OR ROLLBACK then ends the whole transaction, not only the statement.
    private static final String ENDS_THE_TRANSACTION =
        "INSERT OR ROLLBACK INTO catalogue_outbox SELECT * FROM catalogue_outbox";

    // Doc: docs/runtime.md#event-delivery: a change and its events are written in one transaction, and a failure
    // rolls them back; the error reaches the caller as it was thrown. docs/runtime.md#the-stores-held-to-one-contract:
    // a transaction is refused only while another one runs, so the next one starts and commits.
    @Test
    @DisplayName("SQLite catalogue transaction: a throw inside rolls back an append")
    void sqliteCatalogueTransactionAThrowInsideRollsBackAnAppend() {
        try (CatalogueDatabase database = CatalogueDatabase.openInMemory()) {
            OutboxStore outbox = database.ports().outbox();
            Transaction transaction = database.ports().transaction();
            IllegalStateException abort = new IllegalStateException("abort");

            IllegalStateException thrown = Assertions.assertThrows(
                IllegalStateException.class,
                () -> transaction.run(() -> {
                    outbox.append(StoreSamples.entry("rolled-back"));
                    throw abort;
                }));

            Assertions.assertSame(abort, thrown);
            Assertions.assertEquals(List.of(), StoreSamples.ids(outbox.due(0L)));

            transaction.run(() -> outbox.append(StoreSamples.entry("kept")));
            Assertions.assertEquals(List.of("kept"), StoreSamples.ids(outbox.due(0L)));
        }
    }

    // Doc: docs/architecture/faces.md#java-names: Transaction has call(Supplier), which gives the work's value, and
    // run(Runnable); docs/runtime.md#event-delivery: what the work wrote is kept when it ends without an error.
    @Test
    @DisplayName("SQLite catalogue transaction: a value returned from work is returned")
    void sqliteCatalogueTransactionAValueReturnedFromWorkIsReturned() {
        try (CatalogueDatabase database = CatalogueDatabase.openInMemory()) {
            OutboxStore outbox = database.ports().outbox();
            Transaction transaction = database.ports().transaction();
            List<String> value = List.of("value");

            Assertions.assertSame(value, transaction.call(() -> value));
            long seq = transaction.call(() -> outbox.append(StoreSamples.entry("kept")).seq());

            Assertions.assertEquals(List.of("kept"), StoreSamples.ids(outbox.due(0L)));
            Assertions.assertEquals(seq, outbox.due(0L).get(0).seq());
        }
    }

    // Doc: docs/runtime.md#the-stores-held-to-one-contract: a transaction is not reentrant: calling it while it runs
    // throws, and the outer transaction still commits; docs/runtime.md#who-opens-the-transaction: so a use case
    // that a command calls cannot open one of its own, whether it holds the transaction or asks the ports for it.
    @Test
    @DisplayName("SQLite catalogue transaction: a nested call throws and the outer commits")
    void sqliteCatalogueTransactionANestedCallThrowsAndTheOuterCommits() {
        try (CatalogueDatabase database = CatalogueDatabase.openInMemory()) {
            OutboxStore outbox = database.ports().outbox();
            Transaction transaction = database.ports().transaction();

            transaction.run(() -> {
                outbox.append(StoreSamples.entry("before"));
                Assertions.assertThrows(RuntimeException.class, () -> transaction.run(() -> { }));
                Assertions.assertThrows(RuntimeException.class, () -> transaction.call(() -> "nested"));
                Assertions.assertThrows(
                    RuntimeException.class, () -> database.ports().transaction().run(() -> { }));
                outbox.append(StoreSamples.entry("after"));
            });

            Assertions.assertEquals(List.of("before", "after"), StoreSamples.ids(outbox.due(0L)));
        }
    }

    // Doc: docs/runtime.md#sqlite-adapters: a SQLite transaction refuses to commit when its work ended the
    // transaction. The work swallows the failed statement and returns; what it wrote before is gone, and the next
    // transaction starts and commits.
    @Test
    @DisplayName("SQLite catalogue transaction: a transaction whose work ended it refuses to commit")
    void sqliteCatalogueTransactionATransactionWhoseWorkEndedItRefusesToCommit() {
        try (CatalogueDatabase database = CatalogueDatabase.openInMemory()) {
            OutboxStore outbox = database.ports().outbox();
            Transaction transaction = database.ports().transaction();
            OwnerSql sql = database.sql();
            outbox.append(StoreSamples.entry("kept"));

            Assertions.assertThrows(RuntimeException.class, () -> transaction.run(() -> {
                outbox.append(StoreSamples.entry("lost"));
                Assertions.assertThrows(RuntimeException.class, () -> sql.run(ENDS_THE_TRANSACTION));
            }));

            Assertions.assertEquals(List.of("kept"), StoreSamples.ids(outbox.due(0L)));
            transaction.run(() -> outbox.append(StoreSamples.entry("next")));
            Assertions.assertEquals(List.of("kept", "next"), StoreSamples.ids(outbox.due(0L)));
        }
    }

    // Doc: docs/runtime.md#the-stores-held-to-one-contract: a throw inside reaches the caller as it was thrown. That
    // holds too when the statement that failed had already ended the transaction, so that nothing is left to roll
    // back; the next transaction starts and commits.
    @Test
    @DisplayName("SQLite catalogue transaction: an error reaches the caller as thrown when it ended the transaction")
    void sqliteCatalogueTransactionAnErrorReachesTheCallerAsThrownWhenItEndedTheTransaction() {
        try (CatalogueDatabase database = CatalogueDatabase.openInMemory()) {
            OutboxStore outbox = database.ports().outbox();
            Transaction transaction = database.ports().transaction();
            OwnerSql sql = database.sql();
            outbox.append(StoreSamples.entry("kept"));
            List<RuntimeException> raised = new ArrayList<>();

            RuntimeException thrown = Assertions.assertThrows(RuntimeException.class, () -> transaction.run(() -> {
                try {
                    sql.run(ENDS_THE_TRANSACTION);
                } catch (RuntimeException failure) {
                    raised.add(failure);
                    throw failure;
                }
            }));

            Assertions.assertEquals(1, raised.size());
            Assertions.assertSame(raised.get(0), thrown);
            Assertions.assertEquals(List.of("kept"), StoreSamples.ids(outbox.due(0L)));
            transaction.run(() -> outbox.append(StoreSamples.entry("next")));
            Assertions.assertEquals(List.of("kept", "next"), StoreSamples.ids(outbox.due(0L)));
        }
    }
}
