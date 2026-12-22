package library.tests.dispatcher;

import library.commons.ReceiptStore;

// Lead-owned test double: wraps a ReceiptStore and answers false once to has() for one (eventId, handlerId), as a
// reader that missed a receipt another dispatcher had just committed. Every other call goes through.
final class ForgetOnceReceipts implements ReceiptStore {

    private final ReceiptStore inner;
    private final String forgottenEventId;
    private final String forgottenHandlerId;
    private boolean forgotten;

    ForgetOnceReceipts(ReceiptStore inner, String forgottenEventId, String forgottenHandlerId) {
        this.inner = inner;
        this.forgottenEventId = forgottenEventId;
        this.forgottenHandlerId = forgottenHandlerId;
    }

    @Override
    public boolean has(String eventId, String handlerId) {
        if (!forgotten && eventId.equals(forgottenEventId) && handlerId.equals(forgottenHandlerId)) {
            forgotten = true;
            return false;
        }
        return inner.has(eventId, handlerId);
    }

    @Override
    public void record(String eventId, String handlerId) {
        inner.record(eventId, handlerId);
    }
}
