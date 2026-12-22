package library.tests.commons;

import java.util.HashMap;
import java.util.List;
import java.util.Map;
import library.commons.DomainEvent;
import library.commons.Events;
import library.commons.MalformedEvent;
import library.commons.Result;
import library.commons.Results;
import library.commons.ValidationError;
import org.junit.jupiter.api.Assertions;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

// The event envelope, reading event fields and the payload rule: a payload value is text, a whole number within
// plus or minus 2^53 - 1, or null (docs/architecture/events.md#envelope-rules, docs/runtime.md#rules-the-tests-pin-down,
// D117). The exact words of an error are not contract (D113), so a test checks the kind of error and the field it names.
final class EventsTest {

    // Doc: docs/runtime.md#rules-the-tests-pin-down: eventField reads a payload field that must be text and runs the given parser on that text.
    @Test
    @DisplayName("eventField returns the parsed value of a good field")
    void eventFieldReturnsTheParsedValueOfAGoodField() {
        DomainEvent event = EventSamples.handBuilt(EventSamples.payloadOf("bookId", " book-1 "));

        String value = Events.eventField(event, "bookId", EventsTest::bookIdField);

        Assertions.assertEquals("book-1", value);
    }

    // Doc: docs/runtime.md#rules-the-tests-pin-down: a missing field is a MalformedEvent that names the field.
    @Test
    @DisplayName("eventField throws MalformedEvent naming a missing field")
    void eventFieldThrowsMalformedEventNamingAMissingField() {
        DomainEvent event = EventSamples.handBuilt(new HashMap<>());

        MalformedEvent error = Assertions.assertThrows(
            MalformedEvent.class, () -> Events.eventField(event, "bookId", EventsTest::bookIdField));

        Assertions.assertEquals("bookId", error.field());
    }

    // Doc: docs/runtime.md#rules-the-tests-pin-down: a field that is not text is a MalformedEvent that names the field.
    @Test
    @DisplayName("eventField throws MalformedEvent naming a non-string field")
    void eventFieldThrowsMalformedEventNamingANonStringField() {
        DomainEvent event = EventSamples.handBuilt(EventSamples.payloadOf("bookId", 7L));

        MalformedEvent error = Assertions.assertThrows(
            MalformedEvent.class, () -> Events.eventField(event, "bookId", EventsTest::bookIdField));

        Assertions.assertEquals("bookId", error.field());
    }

    // Doc: docs/runtime.md#rules-the-tests-pin-down: text the parser refuses is a MalformedEvent that names the field.
    @Test
    @DisplayName("eventField throws MalformedEvent naming a field whose parse fails")
    void eventFieldThrowsMalformedEventNamingAFieldWhoseParseFails() {
        DomainEvent event = EventSamples.handBuilt(EventSamples.payloadOf("bookId", "   "));

        MalformedEvent error = Assertions.assertThrows(
            MalformedEvent.class, () -> Events.eventField(event, "bookId", EventsTest::bookIdField));

        Assertions.assertEquals("bookId", error.field());
    }

    // Doc: docs/architecture/faces.md#java-names: the Java MalformedEvent has eventType() and eventId() beside field().
    @Test
    @DisplayName("MalformedEvent carries the event type and id")
    void malformedEventCarriesTheEventTypeAndId() {
        DomainEvent event = EventSamples.handBuilt(new HashMap<>());

        MalformedEvent error = Assertions.assertThrows(
            MalformedEvent.class, () -> Events.eventField(event, "bookId", EventsTest::bookIdField));

        Assertions.assertEquals("BookPlacedOnHold", error.eventType());
        Assertions.assertEquals("event-1", error.eventId());
    }

    // Doc: docs/runtime.md#rules-the-tests-pin-down: nullableIntegerField returns null for a null field.
    @Test
    @DisplayName("nullableIntegerField returns null for null")
    void nullableIntegerFieldReturnsNullForNull() {
        DomainEvent event = EventSamples.handBuilt(EventSamples.payloadOf("till", null));

        Assertions.assertNull(Events.nullableIntegerField(event, "till"));
    }

    // Doc: docs/runtime.md#rules-the-tests-pin-down: nullableIntegerField returns the number for a whole number.
    @Test
    @DisplayName("nullableIntegerField returns a safe integer")
    void nullableIntegerFieldReturnsASafeInteger() {
        DomainEvent event = EventSamples.handBuilt(EventSamples.payloadOf("till", 5000L));

        Assertions.assertEquals(Long.valueOf(5000L), Events.nullableIntegerField(event, "till"));
    }

    // Doc: docs/architecture/events.md#envelope-rules: a whole number within plus or minus 9007199254740991 is a payload value, both bounds included.
    @Test
    @DisplayName("nullableIntegerField accepts both safe bounds")
    void nullableIntegerFieldAcceptsBothSafeBounds() {
        DomainEvent high = EventSamples.handBuilt(EventSamples.payloadOf("till", 9007199254740991L));
        DomainEvent low = EventSamples.handBuilt(EventSamples.payloadOf("till", -9007199254740991L));

        Assertions.assertEquals(Long.valueOf(9007199254740991L), Events.nullableIntegerField(high, "till"));
        Assertions.assertEquals(Long.valueOf(-9007199254740991L), Events.nullableIntegerField(low, "till"));
    }

    // Doc: docs/runtime.md#rules-the-tests-pin-down: a missing field is malformed, not null.
    @Test
    @DisplayName("nullableIntegerField refuses a missing field")
    void nullableIntegerFieldRefusesAMissingField() {
        DomainEvent event = EventSamples.handBuilt(new HashMap<>());

        MalformedEvent error = Assertions.assertThrows(
            MalformedEvent.class, () -> Events.nullableIntegerField(event, "till"));

        Assertions.assertEquals("till", error.field());
    }

    // Doc: docs/runtime.md#rules-the-tests-pin-down: a field that is text is a MalformedEvent naming the field.
    @Test
    @DisplayName("nullableIntegerField refuses text")
    void nullableIntegerFieldRefusesText() {
        DomainEvent event = EventSamples.handBuilt(EventSamples.payloadOf("till", "5000"));

        MalformedEvent error = Assertions.assertThrows(
            MalformedEvent.class, () -> Events.nullableIntegerField(event, "till"));

        Assertions.assertEquals("till", error.field());
    }

    // Doc: docs/runtime.md#rules-the-tests-pin-down: a fractional number is a MalformedEvent naming the field.
    @Test
    @DisplayName("nullableIntegerField refuses a fractional number")
    void nullableIntegerFieldRefusesAFractionalNumber() {
        DomainEvent event = EventSamples.handBuilt(EventSamples.payloadOf("till", 1.5));

        MalformedEvent error = Assertions.assertThrows(
            MalformedEvent.class, () -> Events.nullableIntegerField(event, "till"));

        Assertions.assertEquals("till", error.field());
    }

    // Doc: docs/architecture/faces.md#java-names: a Java payload whole number is a Long; an Integer is another value, refused (D117).
    @Test
    @DisplayName("newEvent refuses an Integer payload value")
    void newEventRefusesAnIntegerPayloadValue() {
        Map<String, Object> payload = EventSamples.payloadOf("till", Integer.valueOf(7));

        Assertions.assertThrows(RuntimeException.class, () -> EventSamples.newEventWith(payload));
    }

    // Doc: docs/architecture/events.md#envelope-rules: a fraction is refused when an event is made (D117).
    @Test
    @DisplayName("newEvent refuses a Double payload value")
    void newEventRefusesADoublePayloadValue() {
        Map<String, Object> payload = EventSamples.payloadOf("till", 1.5);

        Assertions.assertThrows(RuntimeException.class, () -> EventSamples.newEventWith(payload));
    }

    // Doc: docs/architecture/events.md#envelope-rules: a boolean, a list or an object is refused when an event is made (D117).
    @Test
    @DisplayName("newEvent refuses a boolean, a list and an object payload value")
    void newEventRefusesABooleanAListAndAnObjectPayloadValue() {
        Map<String, Object> flag = EventSamples.payloadOf("flag", Boolean.TRUE);
        Map<String, Object> items = EventSamples.payloadOf("items", List.of("a"));
        Map<String, Object> thing = EventSamples.payloadOf("thing", new Object());

        Assertions.assertThrows(RuntimeException.class, () -> EventSamples.newEventWith(flag));
        Assertions.assertThrows(RuntimeException.class, () -> EventSamples.newEventWith(items));
        Assertions.assertThrows(RuntimeException.class, () -> EventSamples.newEventWith(thing));
    }

    // Doc: docs/architecture/events.md#envelope-rules: a number beyond plus or minus 9007199254740991 is refused when an event is made (D117).
    @Test
    @DisplayName("newEvent refuses a long outside the safe range")
    void newEventRefusesALongOutsideTheSafeRange() {
        Map<String, Object> above = EventSamples.payloadOf("till", 9007199254740992L);
        Map<String, Object> below = EventSamples.payloadOf("till", -9007199254740992L);

        Assertions.assertThrows(RuntimeException.class, () -> EventSamples.newEventWith(above));
        Assertions.assertThrows(RuntimeException.class, () -> EventSamples.newEventWith(below));
    }

    // Doc: docs/architecture/events.md#envelope-rules: a whole number within plus or minus 9007199254740991 is a payload value, both bounds included, and the event keeps it.
    @Test
    @DisplayName("newEvent accepts both safe bounds")
    void newEventAcceptsBothSafeBounds() {
        DomainEvent high = EventSamples.newEventWith(EventSamples.payloadOf("till", 9007199254740991L));
        DomainEvent low = EventSamples.newEventWith(EventSamples.payloadOf("till", -9007199254740991L));

        Assertions.assertEquals(Long.valueOf(9007199254740991L), high.payload().get("till"));
        Assertions.assertEquals(Long.valueOf(-9007199254740991L), low.payload().get("till"));
    }

    // Doc: docs/architecture/events.md#envelope-rules: text and null are payload values; a null value stays in the payload.
    @Test
    @DisplayName("newEvent accepts a string and a null")
    void newEventAcceptsAStringAndANull() {
        Map<String, Object> payload = EventSamples.payloadOf("bookId", "book-1");
        payload.put("till", null);

        DomainEvent event = EventSamples.newEventWith(payload);

        Assertions.assertEquals(2, event.payload().size());
        Assertions.assertEquals("book-1", event.payload().get("bookId"));
        Assertions.assertTrue(event.payload().containsKey("till"));
        Assertions.assertNull(event.payload().get("till"));
    }

    // Doc: docs/architecture/events.md#envelope-rules: the envelope has the given ids, the type, the aggregate id, the time and the payload; schemaVersion is 1.
    @Test
    @DisplayName("newEvent fills the envelope")
    void newEventFillsTheEnvelope() {
        DomainEvent event = Events.newEvent(
            "BookPlacedOnHold", "book-1", EventSamples.payloadOf("till", 5000L), "event-1", 1000L, "correlation-1", "cause-1");

        Assertions.assertEquals("event-1", event.eventId());
        Assertions.assertEquals("BookPlacedOnHold", event.type());
        Assertions.assertEquals(1, event.schemaVersion());
        Assertions.assertEquals(1000L, event.occurredAt());
        Assertions.assertEquals("book-1", event.aggregateId());
        Assertions.assertEquals("cause-1", event.causationId());
        Assertions.assertEquals("correlation-1", event.correlationId());
        Assertions.assertEquals(Long.valueOf(5000L), event.payload().get("till"));
    }

    // Doc: docs/architecture/events.md#envelope-rules: an event a command publishes has causationId null.
    @Test
    @DisplayName("newEvent keeps a null causationId")
    void newEventKeepsANullCausationId() {
        DomainEvent event = EventSamples.newEventWith(new HashMap<>());

        Assertions.assertNull(event.causationId());
    }

    // Doc: docs/architecture/events.md#envelope-rules: an event keeps its own copy of its payload, so changing the map that was passed in does not change the event.
    @Test
    @DisplayName("newEvent copies the payload")
    void newEventCopiesThePayload() {
        Map<String, Object> payload = EventSamples.payloadOf("bookId", "book-1");

        DomainEvent event = EventSamples.newEventWith(payload);
        payload.put("bookId", "changed");
        payload.put("extra", "added");

        Assertions.assertEquals(1, event.payload().size());
        Assertions.assertEquals("book-1", event.payload().get("bookId"));
    }

    // Doc: docs/architecture/faces.md#java-names: Events.MAX_SAFE_INTEGER, the range bound of events.md#envelope-rules (9007199254740991).
    @Test
    @DisplayName("MAX_SAFE_INTEGER is 2^53 - 1")
    void maxSafeIntegerIs2To53Minus1() {
        Assertions.assertEquals(9007199254740991L, Events.MAX_SAFE_INTEGER);
    }

    // Doc: docs/architecture/events.md#envelope-rules: An event is a fact: its payload cannot be changed after the event is made, and an attempt to change it fails (D123), however the event was built; docs/architecture/faces.md#java-names: every DomainEvent holds its own unmodifiable copy of the payload map.
    @Test
    @DisplayName("an event's payload cannot be changed after the event is made")
    void anEventsPayloadCannotBeChangedAfterTheEventIsMade() {
        Map<String, Object> given = new HashMap<>();
        given.put("bookId", "book-1");
        DomainEvent made = Events.newEvent(
            "BookPlacedOnHold", "book-1", given, "event-1", 1000L, "correlation-1", null);

        Assertions.assertThrows(UnsupportedOperationException.class, () -> made.payload().put("bookId", "book-2"));
        Assertions.assertThrows(UnsupportedOperationException.class, () -> made.payload().put("patronId", "patron-1"));
        Assertions.assertThrows(UnsupportedOperationException.class, () -> made.payload().remove("bookId"));
        Assertions.assertThrows(UnsupportedOperationException.class, () -> made.payload().clear());

        Assertions.assertEquals(Map.of("bookId", "book-1"), made.payload());

        // The same holds for an event built directly, as an outbox does when it reads a row back: its own copy,
        // which a later change to the given map does not reach, and which refuses a change.
        Map<String, Object> source = new HashMap<>();
        source.put("bookId", "book-1");
        DomainEvent built =
            new DomainEvent("event-2", "BookPlacedOnHold", 1, 1000L, "book-1", null, "correlation-1", source);
        source.put("bookId", "book-2");
        Assertions.assertEquals(Map.of("bookId", "book-1"), built.payload());
        Assertions.assertThrows(UnsupportedOperationException.class, () -> built.payload().put("bookId", "book-3"));
        Assertions.assertThrows(UnsupportedOperationException.class, () -> built.payload().clear());
        Assertions.assertEquals(Map.of("bookId", "book-1"), built.payload());
    }

    private static Result<String, ValidationError> bookIdField(String text) {
        return Results.trimmedNonEmpty("bookId", text);
    }
}
