package library.commons;

// Faces.md commons and SilentReceipts: the receipt port keyed by event and handler.
public interface ReceiptStore {

    boolean has(String eventId, String handlerId);

    void record(String eventId, String handlerId);
}
