package library.commons;

// Faces.md commons: the four ports a module hands the bus.
public interface ModulePorts {

    Manifest manifest();

    OutboxStore outbox();

    ReceiptStore receipts();

    Transaction transaction();
}
