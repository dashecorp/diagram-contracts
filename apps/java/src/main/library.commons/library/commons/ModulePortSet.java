package library.commons;

// Faces.md commons: the four ports a module hands the bus.
public record ModulePortSet(
        Manifest manifest,
        OutboxStore outbox,
        ReceiptStore receipts,
        Transaction transaction) implements ModulePorts {
}
