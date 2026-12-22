package library.tests.dispatcher;

import java.util.ArrayList;
import java.util.List;
import java.util.function.Supplier;
import library.commons.Transaction;

// Lead-owned test double: a snapshot transaction. It saves every store it covers, runs the work, and puts the stores
// back when the work throws, then rethrows. It refuses nesting, as the real transaction does.
final class MemoryTransaction implements Transaction {

    private final List<MemoryState> states;
    private boolean active;

    MemoryTransaction(List<MemoryState> states) {
        this.states = List.copyOf(states);
    }

    @Override
    public <T> T call(Supplier<T> work) {
        if (active) {
            throw new IllegalStateException("nested transaction");
        }
        List<Object> saved = new ArrayList<>();
        for (MemoryState state : states) {
            saved.add(state.snapshot());
        }
        active = true;
        try {
            return work.get();
        } catch (RuntimeException | Error failure) {
            for (int index = 0; index < states.size(); index++) {
                states.get(index).restore(saved.get(index));
            }
            throw failure;
        } finally {
            active = false;
        }
    }

    @Override
    public void run(Runnable work) {
        call(() -> {
            work.run();
            return null;
        });
    }
}
