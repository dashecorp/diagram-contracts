package library.tests.commons;

import library.commons.ReceiptStore;

// Lead-owned test double: the bus tests never read or write a receipt, so both methods throw.
final class SilentReceipts implements ReceiptStore {

    @Override
    public boolean has(String eventId, String handlerId) {
        throw new UnsupportedOperationException("has");
    }

    @Override
    public void record(String eventId, String handlerId) {
        throw new UnsupportedOperationException("record");
    }
}
