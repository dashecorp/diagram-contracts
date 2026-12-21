package library.tests.dispatcher;

import java.util.HashSet;
import java.util.Set;
import library.commons.DuplicateReceiptError;
import library.commons.ReceiptStore;

// Lead-owned test double: in-memory receipts with the port behaviour the dispatcher relies on: a second record of the
// same (eventId, handlerId) throws DuplicateReceiptError.
final class MemoryReceipts implements ReceiptStore, MemoryState {

    private Set<String> recorded = new HashSet<>();

    @Override
    public boolean has(String eventId, String handlerId) {
        return recorded.contains(key(eventId, handlerId));
    }

    @Override
    public void record(String eventId, String handlerId) {
        if (!recorded.add(key(eventId, handlerId))) {
            throw new DuplicateReceiptError(eventId, handlerId);
        }
    }

    int size() {
        return recorded.size();
    }

    @Override
    public Object snapshot() {
        return new HashSet<>(recorded);
    }

    @Override
    public void restore(Object state) {
        recorded = new HashSet<>(restoredKeys(state));
    }

    // The snapshot is this store's own HashSet of keys; the cast is checked by reading each element as a String.
    private static Set<String> restoredKeys(Object state) {
        Set<String> keys = new HashSet<>();
        for (Object key : (Set<?>) state) {
            keys.add((String) key);
        }
        return keys;
    }

    private static String key(String eventId, String handlerId) {
        return eventId + "|" + handlerId;
    }
}
