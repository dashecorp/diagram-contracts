package library.commons;

import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.function.Function;

public final class Events {

    // Rule 5 and events.md envelope rules: the payload whole-number bound, 2^53 - 1.
    public static final long MAX_SAFE_INTEGER = 9007199254740991L;

    private static final int SCHEMA_VERSION = 1;

    private Events() {
    }

    public static DomainEvent newEvent(
            String type,
            String aggregateId,
            Map<String, Object> payload,
            String eventId,
            long occurredAt,
            String correlationId,
            String causationId) {
        Map<String, Object> copiedPayload = copyCheckedPayload(payload);
        return new DomainEvent(
                eventId,
                type,
                SCHEMA_VERSION,
                occurredAt,
                aggregateId,
                causationId,
                correlationId,
                copiedPayload);
    }

    // Rule 6: a missing, non-text or parser-refused field is malformed and names the field.
    public static <T> T eventField(
            DomainEvent event, String field, Function<String, Result<T, ValidationError>> parser) {
        Map<String, Object> payload = event.payload();
        if (payload == null || !payload.containsKey(field)) {
            throw malformed(event, field, "field is missing");
        }
        Object value = payload.get(field);
        if (!(value instanceof String text)) {
            throw malformed(event, field, "field is not text");
        }
        Result<T, ValidationError> parsed = parser.apply(text);
        if (parsed == null || !parsed.isOk()) {
            throw malformed(event, field, "field was refused by its parser");
        }
        return parsed.value();
    }

    // Rule 7: a missing field is malformed, null is null, and only a safe whole number is a value.
    public static Long nullableIntegerField(DomainEvent event, String field) {
        Map<String, Object> payload = event.payload();
        if (payload == null || !payload.containsKey(field)) {
            throw malformed(event, field, "field is missing");
        }
        Object value = payload.get(field);
        if (value == null) {
            return null;
        }
        if (value instanceof Long number
                && number >= -MAX_SAFE_INTEGER
                && number <= MAX_SAFE_INTEGER) {
            return number;
        }
        throw malformed(event, field, "field is not a safe whole number");
    }

    // Rule 5: publishing checks the same payload rule as making an event.
    static void validatePayload(Map<String, Object> payload) {
        if (payload == null) {
            throw new IllegalArgumentException("payload is required");
        }
        for (String field : payload.keySet()) {
            validatePayloadValue(field, payload.get(field));
        }
    }

    // events.md, Envelope rules, D123: an event is a fact, so its own payload copy is unmodifiable.
    private static Map<String, Object> copyCheckedPayload(Map<String, Object> payload) {
        validatePayload(payload);
        return Collections.unmodifiableMap(new LinkedHashMap<>(payload));
    }

    private static void validatePayloadValue(String field, Object value) {
        if (value == null || value instanceof String) {
            return;
        }
        if (value instanceof Long number) {
            if (number >= -MAX_SAFE_INTEGER && number <= MAX_SAFE_INTEGER) {
                return;
            }
            throw new IllegalArgumentException(
                    "payload field " + field + " is outside the safe whole number range");
        }
        throw new IllegalArgumentException(
                "payload field " + field + " is not text, a safe whole number or null");
    }

    private static MalformedEvent malformed(DomainEvent event, String field, String reason) {
        return new MalformedEvent(
                event.type(),
                event.eventId(),
                field,
                "event " + event.type() + " (" + event.eventId() + ") field " + field + ": " + reason);
    }
}
