package library.tests.dispatcher;

import java.util.List;
import library.commons.Manifest;
import library.commons.ModulePorts;

// Lead-owned test double: one module's four ports, in memory. Its transaction covers the outbox and the receipts, so a
// handler's receipt, its appended events and its other effects roll back together.
final class MemoryModule implements ModulePorts {

    private final Manifest manifest;
    private final MemoryOutbox outbox = new MemoryOutbox();
    private final MemoryReceipts receipts = new MemoryReceipts();
    private final MemoryTransaction transaction = new MemoryTransaction(List.of(outbox, receipts));

    MemoryModule(Manifest manifest) {
        this.manifest = manifest;
    }

    @Override
    public Manifest manifest() {
        return manifest;
    }

    @Override
    public MemoryOutbox outbox() {
        return outbox;
    }

    @Override
    public MemoryReceipts receipts() {
        return receipts;
    }

    @Override
    public MemoryTransaction transaction() {
        return transaction;
    }
}
