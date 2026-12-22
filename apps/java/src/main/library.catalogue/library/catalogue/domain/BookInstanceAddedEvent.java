package library.catalogue.domain;

import java.util.LinkedHashMap;
import java.util.Map;
import library.catalogue.BookInstance;
import library.commons.DomainEvent;
import library.commons.Events;

// events.md, Events and their payloads and Envelope rules: catalogue's one event envelope and four fields.
public final class BookInstanceAddedEvent {

    private static final String EVENT_TYPE = "BookInstanceAddedToCatalogue";
    private static final String PAYLOAD_BOOK_ID = "bookId";
    private static final String PAYLOAD_ISBN = "isbn";
    private static final String PAYLOAD_BOOK_TYPE = "bookType";
    private static final String PAYLOAD_LIBRARY_BRANCH_ID = "libraryBranchId";

    private BookInstanceAddedEvent() {
    }

    public static DomainEvent create(BookInstance instance, String eventId, long occurredAt) {
        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put(PAYLOAD_BOOK_ID, instance.id().value());
        payload.put(PAYLOAD_ISBN, instance.isbn().value());
        payload.put(PAYLOAD_BOOK_TYPE, instance.bookType().value());
        payload.put(PAYLOAD_LIBRARY_BRANCH_ID, instance.libraryBranchId().value());
        return Events.newEvent(
                EVENT_TYPE,
                instance.id().value(),
                payload,
                eventId,
                occurredAt,
                eventId,
                null);
    }
}
