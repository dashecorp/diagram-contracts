package library.commons;

import java.util.LinkedHashMap;
import java.util.Map;

// runtime.md, SQLite adapters, rules 1 to 9 and 13: the outbox keeps an event and its attempts as
// text so they read back exactly. Every text is length-prefixed, so quotes, braces, newlines,
// empty text and any Unicode survive unchanged.
final class OutboxCodec {

    private OutboxCodec() {
    }

    static String encodeEvent(DomainEvent event) {
        if (event == null) {
            throw new IllegalArgumentException("event is required");
        }
        Map<String, Object> payload = event.payload();
        if (payload == null) {
            throw new IllegalArgumentException("event payload is required");
        }
        StringBuilder out = new StringBuilder();
        out.append("V1|");
        writeString(out, event.eventId());
        writeString(out, event.type());
        out.append(event.schemaVersion()).append('|');
        out.append(event.occurredAt()).append('|');
        writeString(out, event.aggregateId());
        writeString(out, event.causationId());
        writeString(out, event.correlationId());
        out.append(payload.size()).append('|');
        for (Map.Entry<String, Object> field : payload.entrySet()) {
            writeString(out, field.getKey());
            writeValue(out, field.getKey(), field.getValue());
        }
        return out.toString();
    }

    static DomainEvent decodeEvent(String text) {
        if (text == null) {
            throw new IllegalStateException("stored event text is missing");
        }
        Cursor cursor = new Cursor(text);
        cursor.expect("V1|");
        String eventId = readString(cursor);
        String type = readString(cursor);
        int schemaVersion = readInt(cursor);
        long occurredAt = readLong(cursor);
        String aggregateId = readString(cursor);
        String causationId = readString(cursor);
        String correlationId = readString(cursor);
        int fields = readInt(cursor);
        if (fields < 0) {
            throw malformed();
        }
        Map<String, Object> payload = new LinkedHashMap<>();
        for (int index = 0; index < fields; index++) {
            String field = readString(cursor);
            if (field == null) {
                throw malformed();
            }
            payload.put(field, readValue(cursor));
        }
        if (cursor.remaining() != 0) {
            throw malformed();
        }
        return new DomainEvent(
                eventId,
                type,
                schemaVersion,
                occurredAt,
                aggregateId,
                causationId,
                correlationId,
                payload);
    }

    static String encodeAttempts(Map<String, Integer> attempts) {
        if (attempts == null) {
            throw new IllegalArgumentException("attempts are required");
        }
        StringBuilder out = new StringBuilder();
        out.append(attempts.size()).append('|');
        for (Map.Entry<String, Integer> attempt : attempts.entrySet()) {
            writeString(out, attempt.getKey());
            Integer number = attempt.getValue();
            if (number == null) {
                out.append("N|");
            } else {
                out.append('L').append(number.intValue()).append('|');
            }
        }
        return out.toString();
    }

    static Map<String, Integer> decodeAttempts(String text) {
        if (text == null) {
            throw new IllegalStateException("stored attempts text is missing");
        }
        Cursor cursor = new Cursor(text);
        int count = readInt(cursor);
        if (count < 0) {
            throw malformed();
        }
        Map<String, Integer> attempts = new LinkedHashMap<>();
        for (int index = 0; index < count; index++) {
            String handlerId = readString(cursor);
            if (handlerId == null) {
                throw malformed();
            }
            char tag = cursor.next();
            if (tag == 'N') {
                cursor.expect('|');
                attempts.put(handlerId, null);
            } else if (tag == 'L') {
                String number = cursor.until('|');
                attempts.put(handlerId, Integer.valueOf(parseIntToken(number)));
            } else {
                throw malformed();
            }
        }
        if (cursor.remaining() != 0) {
            throw malformed();
        }
        return attempts;
    }

    private static void writeString(StringBuilder out, String value) {
        if (value == null) {
            out.append("N|");
            return;
        }
        out.append('S').append(value.length()).append(':').append(value).append('|');
    }

    private static void writeValue(StringBuilder out, String field, Object value) {
        if (value == null) {
            out.append("N|");
        } else if (value instanceof String text) {
            writeString(out, text);
        } else if (value instanceof Long number) {
            out.append('L').append(number.longValue()).append('|');
        } else {
            throw new IllegalArgumentException(
                    "payload field " + field + " is not text, a safe whole number or null");
        }
    }

    private static Object readValue(Cursor cursor) {
        char tag = cursor.next();
        if (tag == 'N') {
            cursor.expect('|');
            return null;
        }
        if (tag == 'S') {
            return readTextBody(cursor);
        }
        if (tag == 'L') {
            String number = cursor.until('|');
            return Long.valueOf(parseLongToken(number));
        }
        throw malformed();
    }

    private static String readString(Cursor cursor) {
        char tag = cursor.next();
        if (tag == 'N') {
            cursor.expect('|');
            return null;
        }
        if (tag == 'S') {
            return readTextBody(cursor);
        }
        throw malformed();
    }

    private static String readTextBody(Cursor cursor) {
        String digits = cursor.until(':');
        int length = parseIntToken(digits);
        if (length < 0) {
            throw malformed();
        }
        String value = cursor.take(length);
        cursor.expect('|');
        return value;
    }

    private static int readInt(Cursor cursor) {
        return parseIntToken(cursor.until('|'));
    }

    private static long readLong(Cursor cursor) {
        return parseLongToken(cursor.until('|'));
    }

    private static int parseIntToken(String token) {
        long value = parseLongToken(token);
        if (value < Integer.MIN_VALUE || value > Integer.MAX_VALUE) {
            throw malformed();
        }
        return (int) value;
    }

    // The stored text is parsed without naming an exception type outside the layer's allow-list.
    private static long parseLongToken(String token) {
        if (token.isEmpty()) {
            throw malformed();
        }
        int index = 0;
        boolean negative = false;
        if (token.charAt(0) == '-') {
            negative = true;
            index = 1;
        }
        if (index == token.length()) {
            throw malformed();
        }
        long value = 0L;
        long limit = Long.MIN_VALUE / 10L;
        for (; index < token.length(); index++) {
            char current = token.charAt(index);
            if (current < '0' || current > '9') {
                throw malformed();
            }
            int digit = current - '0';
            if (value < limit) {
                throw malformed();
            }
            if (value == limit && digit > 8) {
                throw malformed();
            }
            value = value * 10L - digit;
        }
        if (!negative) {
            if (value == Long.MIN_VALUE) {
                throw malformed();
            }
            value = -value;
        }
        return value;
    }

    private static IllegalStateException malformed() {
        return new IllegalStateException("stored outbox text is malformed");
    }

    private static final class Cursor {

        private final String text;
        private int position;

        private Cursor(String text) {
            this.text = text;
        }

        private int remaining() {
            return text.length() - position;
        }

        private char next() {
            if (position >= text.length()) {
                throw malformed();
            }
            char value = text.charAt(position);
            position++;
            return value;
        }

        private void expect(String expected) {
            if (!text.startsWith(expected, position)) {
                throw malformed();
            }
            position += expected.length();
        }

        private void expect(char expected) {
            if (next() != expected) {
                throw malformed();
            }
        }

        private String until(char delimiter) {
            int end = text.indexOf(delimiter, position);
            if (end < 0) {
                throw malformed();
            }
            String value = text.substring(position, end);
            position = end + 1;
            return value;
        }

        private String take(int length) {
            if (length < 0 || length > remaining()) {
                throw malformed();
            }
            String value = text.substring(position, position + length);
            position += length;
            return value;
        }
    }
}
