package library.lending.patron.application;

import java.util.Map;
import java.util.function.LongSupplier;
import java.util.function.Supplier;
import library.commons.DomainEvent;
import library.commons.Events;
import library.commons.Publisher;
import library.commons.Results;
import library.lending.patron.CreatePatronInput;
import library.lending.patron.PatronCreated;
import library.lending.patron.PatronId;
import library.lending.patron.domain.Patron;

// events.md, Events and their payloads: PatronCreated carries patronId and patronType as text.
// events.md, Envelope rules: a command's event carries the command's correlation id and no cause.
public final class CreatePatron {

    private static final String PATRON_CREATED = "PatronCreated";
    private static final String FIELD_PATRON_ID = "patronId";
    private static final String FIELD_PATRON_TYPE = "patronType";

    private final PatronStore store;
    private final Publisher publisher;
    private final LongSupplier clock;
    private final Supplier<String> ids;

    public CreatePatron(
            PatronStore store, Publisher publisher, LongSupplier clock, Supplier<String> ids) {
        this.store = store;
        this.publisher = publisher;
        this.clock = clock;
        this.ids = ids;
    }

    public PatronCreated execute(CreatePatronInput input) {
        String correlationId = ids.get();
        PatronId patronId = Results.valueOrThrow(PatronId.of(ids.get()));
        Patron patron = Patron.newPatron(patronId, input.patronType());
        store.add(patron);
        Map<String, Object> payload = Map.of(
                FIELD_PATRON_ID, patronId.value(),
                FIELD_PATRON_TYPE, input.patronType().value());
        DomainEvent event = Events.newEvent(
                PATRON_CREATED,
                patronId.value(),
                payload,
                ids.get(),
                clock.getAsLong(),
                correlationId,
                null);
        publisher.publish(event);
        return new PatronCreated(patronId, input.patronType());
    }
}
