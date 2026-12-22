package library.commons;

// Rule 6 and faces.md commons: a malformed event names the event and the field that failed.
public final class MalformedEvent extends RuntimeException {

    private static final long serialVersionUID = 1L;

    private final String eventType;
    private final String eventId;
    private final String field;

    MalformedEvent(String eventType, String eventId, String field, String message) {
        super(message);
        this.eventType = eventType;
        this.eventId = eventId;
        this.field = field;
    }

    public String eventType() {
        return eventType;
    }

    public String eventId() {
        return eventId;
    }

    public String field() {
        return field;
    }
}
