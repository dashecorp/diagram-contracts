package library.commons;

import java.sql.Connection;
import java.sql.SQLException;
import java.util.function.Supplier;

// runtime.md, The stores held to one contract, rules 10, 11 and 12; runtime.md, SQLite adapters,
// rule 14: one transaction on the database's one connection, never reentrant.
final class SqliteTransaction implements Transaction {

    private final Connection connection;
    private boolean running;

    SqliteTransaction(Connection connection) {
        this.connection = connection;
    }

    @Override
    public <T> T call(Supplier<T> work) {
        if (work == null) {
            throw new IllegalArgumentException("work is required");
        }
        if (running) {
            throw new IllegalStateException("transaction is already running");
        }
        try {
            connection.setAutoCommit(false);
        } catch (SQLException failure) {
            throw new IllegalStateException("cannot begin transaction", failure);
        }
        running = true;
        try {
            T value = work.get();
            commit();
            return value;
        } catch (RuntimeException failure) {
            rollback(failure);
            throw failure;
        } finally {
            running = false;
        }
    }

    @Override
    public void run(Runnable work) {
        if (work == null) {
            throw new IllegalArgumentException("work is required");
        }
        call(() -> {
            work.run();
            return null;
        });
    }

    // runtime.md, SQLite adapters, rule 14: a work that ended the transaction is refused, never
    // reported as a silent commit.
    private void commit() {
        try {
            if (connection.getAutoCommit()) {
                throw new IllegalStateException("transaction was ended by its work");
            }
            connection.commit();
            connection.setAutoCommit(true);
        } catch (SQLException failure) {
            throw new IllegalStateException("cannot commit transaction", failure);
        }
    }

    // runtime.md, Event delivery, rule 10: the work's own error reaches the caller unchanged.
    private void rollback(RuntimeException failure) {
        try {
            connection.rollback();
        } catch (SQLException rollbackFailure) {
            failure.addSuppressed(new IllegalStateException("cannot roll back transaction", rollbackFailure));
        }
        try {
            connection.setAutoCommit(true);
        } catch (SQLException restoreFailure) {
            failure.addSuppressed(new IllegalStateException("cannot restore auto-commit", restoreFailure));
        }
    }
}
