package library.commons;

// Faces.md commons: a duplicate receipt names the event and the handler.
public final class DuplicateReceiptError extends RuntimeException {

    private static final long serialVersionUID = 1L;

    private final String eventId;
    private final String handlerId;

    public DuplicateReceiptError(String eventId, String handlerId) {
        super("receipt already recorded for event " + eventId + " and handler " + handlerId);
        this.eventId = eventId;
        this.handlerId = handlerId;
    }

    public String eventId() {
        return eventId;
    }

    public String handlerId() {
        return handlerId;
    }
}
