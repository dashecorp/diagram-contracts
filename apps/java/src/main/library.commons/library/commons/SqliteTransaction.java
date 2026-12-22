package library.commons;

import java.sql.Connection;
import java.sql.SQLException;
import java.util.function.Supplier;

// One transaction on the database's one connection, never reentrant; a work's own error reaches
// the caller unchanged and rolls back what it wrote.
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
            T value;
            try {
                value = work.get();
            } catch (Throwable failure) {
                rollbackAfterFailure(failure);
                throw failure;
            }
            commit();
            return value;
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

    // The commit itself refuses when the work ended the transaction; its failure reaches the
    // caller and the connection returns to auto-commit.
    private void commit() {
        SQLException commitFailure = null;
        try {
            connection.commit();
        } catch (SQLException failure) {
            commitFailure = failure;
        }
        SQLException restoreFailure = null;
        try {
            connection.setAutoCommit(true);
        } catch (SQLException failure) {
            restoreFailure = failure;
        }
        if (commitFailure != null) {
            if (restoreFailure != null) {
                commitFailure.addSuppressed(restoreFailure);
            }
            throw new IllegalStateException("cannot commit transaction", commitFailure);
        }
        if (restoreFailure != null) {
            throw new IllegalStateException("cannot restore auto-commit", restoreFailure);
        }
    }

    // The work's own error reaches the caller unchanged after its writes are rolled back; any failure
    // to roll back or restore auto-commit is attached to it instead of replacing it.
    private void rollbackAfterFailure(Throwable workFailure) {
        try {
            connection.rollback();
        } catch (Throwable failure) {
            workFailure.addSuppressed(failure);
        }
        try {
            connection.setAutoCommit(true);
        } catch (Throwable failure) {
            workFailure.addSuppressed(failure);
        }
    }
}
