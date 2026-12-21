package library.tests.commons;

import java.util.HashMap;
import java.util.Map;
import library.commons.DomainEvent;
import library.commons.Events;
import library.commons.LibraryBranchId;
import library.commons.MalformedEvent;
import library.commons.Result;
import library.commons.Results;
import library.commons.ValidationError;
import org.junit.jupiter.api.Assertions;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

// The event envelope and its payload rule: a payload value is a String, a Long or null, and a Long stays within
// +-(2^53 - 1), the one range the three apps carry exactly (docs/architecture/events.md, ADR 0006).
final class EventsTest {

    // C# EventTests: eventField returns the parsed value of a good field; the parse runs on the raw text.
    @Test
    @DisplayName("eventField returns the parsed value of a good field")
    void eventFieldReturnsTheParsedValueOfAGoodField() {
        DomainEvent event = EventSamples.handBuilt(EventSamples.payloadOf("bookId", " book-1 "));

        String value = Events.eventField(event, "bookId", EventsTest::bookIdField);

        Assertions.assertEquals("book-1", value);
    }

    // C# EventTests: eventField throws MalformedEvent naming a missing field.
    @Test
    @DisplayName("eventField throws MalformedEvent naming a missing field")
    void eventFieldThrowsMalformedEventNamingAMissingField() {
        DomainEvent event = EventSamples.handBuilt(new HashMap<>());

        MalformedEvent error = Assertions.assertThrowsExactly(
            MalformedEvent.class, () -> Events.eventField(event, "bookId", EventsTest::bookIdField));

        assertMalformed("bookId", "bookId must be a string", error);
    }

    // C# EventTests: eventField throws MalformedEvent naming a non-string field.
    @Test
    @DisplayName("eventField throws MalformedEvent naming a non-string field")
    void eventFieldThrowsMalformedEventNamingANonStringField() {
        DomainEvent event = EventSamples.handBuilt(EventSamples.payloadOf("bookId", 7L));

        MalformedEvent error = Assertions.assertThrowsExactly(
            MalformedEvent.class, () -> Events.eventField(event, "bookId", EventsTest::bookIdField));

        assertMalformed("bookId", "bookId must be a string", error);
    }

    // C# EventTests: eventField throws MalformedEvent naming a field whose parse fails; the reason is the parse error's message.
    @Test
    @DisplayName("eventField throws MalformedEvent naming a field whose parse fails")
    void eventFieldThrowsMalformedEventNamingAFieldWhoseParseFails() {
        DomainEvent event = EventSamples.handBuilt(EventSamples.payloadOf("bookId", "   "));

        MalformedEvent error = Assertions.assertThrowsExactly(
            MalformedEvent.class, () -> Events.eventField(event, "bookId", EventsTest::bookIdField));

        assertMalformed("bookId", "bookId must not be empty", error);
    }

    // C# EventTests: nullableIntegerField returns null for a null value.
    @Test
    @DisplayName("nullableIntegerField returns null for null")
    void nullableIntegerFieldReturnsNullForNull() {
        DomainEvent event = EventSamples.handBuilt(EventSamples.payloadOf("till", null));

        Assertions.assertNull(Events.nullableIntegerField(event, "till"));
    }

    // C# EventTests: nullableIntegerField returns a safe integer.
    @Test
    @DisplayName("nullableIntegerField returns a safe integer")
    void nullableIntegerFieldReturnsASafeInteger() {
        DomainEvent event = EventSamples.handBuilt(EventSamples.payloadOf("till", 5000L));

        Assertions.assertEquals(Long.valueOf(5000L), Events.nullableIntegerField(event, "till"));
    }

    // C# EventTests: nullableIntegerField accepts both safe bounds, +-9007199254740991.
    @Test
    @DisplayName("nullableIntegerField accepts both safe bounds")
    void nullableIntegerFieldAcceptsBothSafeBounds() {
        DomainEvent high = EventSamples.handBuilt(EventSamples.payloadOf("till", 9007199254740991L));
        DomainEvent low = EventSamples.handBuilt(EventSamples.payloadOf("till", -9007199254740991L));

        Assertions.assertEquals(Long.valueOf(9007199254740991L), Events.nullableIntegerField(high, "till"));
        Assertions.assertEquals(Long.valueOf(-9007199254740991L), Events.nullableIntegerField(low, "till"));
    }

    // C# EventTests: nullableIntegerField refuses 9007199254740992, just above the safe range.
    @Test
    @DisplayName("nullableIntegerField refuses a long just above the safe range")
    void nullableIntegerFieldRefusesALongJustAboveTheSafeRange() {
        DomainEvent event = EventSamples.handBuilt(EventSamples.payloadOf("till", 9007199254740992L));

        MalformedEvent error = Assertions.assertThrowsExactly(
            MalformedEvent.class, () -> Events.nullableIntegerField(event, "till"));

        assertMalformed("till", "till must be a number or null", error);
    }

    // C# EventTests: nullableIntegerField refuses -9007199254740992, just below the safe range.
    @Test
    @DisplayName("nullableIntegerField refuses a long just below the safe range")
    void nullableIntegerFieldRefusesALongJustBelowTheSafeRange() {
        DomainEvent event = EventSamples.handBuilt(EventSamples.payloadOf("till", -9007199254740992L));

        MalformedEvent error = Assertions.assertThrowsExactly(
            MalformedEvent.class, () -> Events.nullableIntegerField(event, "till"));

        assertMalformed("till", "till must be a number or null", error);
    }

    // C# EventTests: nullableIntegerField refuses a missing field (malformed, not absent).
    @Test
    @DisplayName("nullableIntegerField refuses a missing field")
    void nullableIntegerFieldRefusesAMissingField() {
        DomainEvent event = EventSamples.handBuilt(new HashMap<>());

        MalformedEvent error = Assertions.assertThrowsExactly(
            MalformedEvent.class, () -> Events.nullableIntegerField(event, "till"));

        assertMalformed("till", "till must be a number or null", error);
    }

    // C# EventTests: nullableIntegerField refuses text, "5000".
    @Test
    @DisplayName("nullableIntegerField refuses text")
    void nullableIntegerFieldRefusesText() {
        DomainEvent event = EventSamples.handBuilt(EventSamples.payloadOf("till", "5000"));

        MalformedEvent error = Assertions.assertThrowsExactly(
            MalformedEvent.class, () -> Events.nullableIntegerField(event, "till"));

        assertMalformed("till", "till must be a number or null", error);
    }

    // C# EventTests: nullableIntegerField refuses a fractional number, 1.5.
    @Test
    @DisplayName("nullableIntegerField refuses a fractional number")
    void nullableIntegerFieldRefusesAFractionalNumber() {
        DomainEvent event = EventSamples.handBuilt(EventSamples.payloadOf("till", 1.5));

        MalformedEvent error = Assertions.assertThrowsExactly(
            MalformedEvent.class, () -> Events.nullableIntegerField(event, "till"));

        assertMalformed("till", "till must be a number or null", error);
    }

    // C# EventTests: newEvent refuses an Integer (only a Long is a number); the message names the field.
    @Test
    @DisplayName("newEvent refuses an Integer payload value")
    void newEventRefusesAnIntegerPayloadValue() {
        Map<String, Object> payload = EventSamples.payloadOf("till", 7);

        IllegalArgumentException error = Assertions.assertThrowsExactly(
            IllegalArgumentException.class, () -> EventSamples.newEventWith(payload));

        Assertions.assertTrue(error.getMessage().contains("till"));
    }

    // C# EventTests: newEvent refuses a Double.
    @Test
    @DisplayName("newEvent refuses a Double payload value")
    void newEventRefusesADoublePayloadValue() {
        Map<String, Object> payload = EventSamples.payloadOf("till", 1.5);

        IllegalArgumentException error = Assertions.assertThrowsExactly(
            IllegalArgumentException.class, () -> EventSamples.newEventWith(payload));

        Assertions.assertTrue(error.getMessage().contains("till"));
    }

    // C# EventTests: newEvent refuses another object, such as a LibraryBranchId.
    @Test
    @DisplayName("newEvent refuses an object payload value")
    void newEventRefusesAnObjectPayloadValue() {
        Map<String, Object> payload = EventSamples.payloadOf("branch", LibraryBranchId.of("branch-1").value());

        IllegalArgumentException error = Assertions.assertThrowsExactly(
            IllegalArgumentException.class, () -> EventSamples.newEventWith(payload));

        Assertions.assertTrue(error.getMessage().contains("branch"));
    }

    // C# EventTests: newEvent refuses a long above the safe range.
    @Test
    @DisplayName("newEvent refuses a long above the safe range")
    void newEventRefusesALongAboveTheSafeRange() {
        Map<String, Object> payload = EventSamples.payloadOf("till", 9007199254740992L);

        IllegalArgumentException error = Assertions.assertThrowsExactly(
            IllegalArgumentException.class, () -> EventSamples.newEventWith(payload));

        Assertions.assertTrue(error.getMessage().contains("till"));
    }

    // C# EventTests: newEvent refuses a long below the safe range.
    @Test
    @DisplayName("newEvent refuses a long below the safe range")
    void newEventRefusesALongBelowTheSafeRange() {
        Map<String, Object> payload = EventSamples.payloadOf("till", -9007199254740992L);

        IllegalArgumentException error = Assertions.assertThrowsExactly(
            IllegalArgumentException.class, () -> EventSamples.newEventWith(payload));

        Assertions.assertTrue(error.getMessage().contains("till"));
    }

    // C# EventTests: newEvent accepts both safe bounds and keeps the values.
    @Test
    @DisplayName("newEvent accepts both safe bounds")
    void newEventAcceptsBothSafeBounds() {
        DomainEvent high = EventSamples.newEventWith(EventSamples.payloadOf("till", 9007199254740991L));
        DomainEvent low = EventSamples.newEventWith(EventSamples.payloadOf("till", -9007199254740991L));

        Assertions.assertEquals(Long.valueOf(9007199254740991L), high.payload().get("till"));
        Assertions.assertEquals(Long.valueOf(-9007199254740991L), low.payload().get("till"));
    }

    // C# Events.CheckPayload: a String and null are payload values; a null value stays in the payload.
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

    // C# Events.NewEvent: the envelope carries every argument, with schemaVersion 1.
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

    // C# Events.NewEvent: a null causationId stays null.
    @Test
    @DisplayName("newEvent keeps a null causationId")
    void newEventKeepsANullCausationId() {
        DomainEvent event = EventSamples.newEventWith(new HashMap<>());

        Assertions.assertNull(event.causationId());
    }

    // C# Events.NewEvent: the payload is a copy, so a later change to the caller's map cannot change the event.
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

    // C# Events.MaxSafeInteger: 2^53 - 1, JavaScript's Number.MAX_SAFE_INTEGER.
    @Test
    @DisplayName("MAX_SAFE_INTEGER is 2^53 - 1")
    void maxSafeIntegerIs2To53Minus1() {
        Assertions.assertEquals(9007199254740991L, Events.MAX_SAFE_INTEGER);
    }

    // C# MalformedEvent: the message reads "malformed <type> <eventId>: <reason>".
    @Test
    @DisplayName("MalformedEvent message names the event type and id")
    void malformedEventMessageNamesTheEventTypeAndId() {
        DomainEvent event = EventSamples.handBuilt(new HashMap<>());

        MalformedEvent error = Assertions.assertThrowsExactly(
            MalformedEvent.class, () -> Events.eventField(event, "bookId", EventsTest::bookIdField));

        Assertions.assertEquals("malformed BookPlacedOnHold event-1: bookId must be a string", error.getMessage());
    }

    private static Result<String, ValidationError> bookIdField(String text) {
        return Results.trimmedNonEmpty("bookId", text);
    }

    private static void assertMalformed(String field, String reason, MalformedEvent error) {
        Assertions.assertEquals("BookPlacedOnHold", error.eventType());
        Assertions.assertEquals("event-1", error.eventId());
        Assertions.assertEquals(field, error.field());
        Assertions.assertTrue(error.getMessage().endsWith(": " + reason));
    }
}
