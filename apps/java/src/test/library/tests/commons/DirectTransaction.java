package library.tests.commons;

import java.util.function.Supplier;
import library.commons.Transaction;

// Lead-owned test double: runs the work at once, with no commit or rollback. The bus tests only need a port to hold.
final class DirectTransaction implements Transaction {

    @Override
    public <T> T call(Supplier<T> work) {
        return work.get();
    }

    @Override
    public void run(Runnable work) {
        work.run();
    }
}
