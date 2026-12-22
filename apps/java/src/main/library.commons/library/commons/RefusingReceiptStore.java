package library.commons;

// A module that handles no events refuses both receipt calls.
final class RefusingReceiptStore implements ReceiptStore {

    @Override
    public boolean has(String eventId, String handlerId) {
        throw new UnsupportedOperationException("this module handles no events");
    }

    @Override
    public void record(String eventId, String handlerId) {
        throw new UnsupportedOperationException("this module handles no events");
    }
}
