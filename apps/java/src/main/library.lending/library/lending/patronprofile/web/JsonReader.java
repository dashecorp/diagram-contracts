package library.lending.patronprofile.web;

import java.util.ArrayList;
import java.util.List;
import java.util.Optional;

// docs/architecture/flows/place-on-hold.md "The HTTP route": the route reads the body as RFC 8259 JSON
// text, bounds nesting so no depth fails the route, and reports invalid text as no value.
final class JsonReader {

    private static final int MAX_DEPTH = 64;

    private final String text;
    private int index;

    private JsonReader(String text) {
        this.text = text;
    }

    static Optional<JsonValue> read(String text) {
        if (text == null) {
            return Optional.empty();
        }
        JsonReader reader = new JsonReader(text);
        try {
            reader.skipWhitespace();
            JsonValue value = reader.readValue(0);
            reader.skipWhitespace();
            if (reader.index != text.length()) {
                return Optional.empty();
            }
            return Optional.of(value);
        } catch (InvalidJsonException invalidJson) {
            return Optional.empty();
        }
    }

    private JsonValue readValue(int depth) {
        if (index >= text.length()) {
            throw invalid();
        }
        char next = text.charAt(index);
        return switch (next) {
            case '{' -> {
                if (depth >= MAX_DEPTH) {
                    throw invalid();
                }
                yield readObject(depth + 1);
            }
            case '[' -> {
                if (depth >= MAX_DEPTH) {
                    throw invalid();
                }
                yield readArray(depth + 1);
            }
            case '"' -> readString();
            case 't' -> {
                readLiteral("true");
                yield new JsonBoolean(true);
            }
            case 'f' -> {
                readLiteral("false");
                yield new JsonBoolean(false);
            }
            case 'n' -> {
                readLiteral("null");
                yield new JsonNull();
            }
            case '-', '0', '1', '2', '3', '4', '5', '6', '7', '8', '9' -> readNumber();
            default -> throw invalid();
        };
    }

    private JsonObject readObject(int depth) {
        index++;
        List<JsonField> fields = new ArrayList<>();
        skipWhitespace();
        if (index < text.length() && text.charAt(index) == '}') {
            index++;
            return new JsonObject(fields);
        }
        while (true) {
            skipWhitespace();
            if (index >= text.length() || text.charAt(index) != '"') {
                throw invalid();
            }
            JsonString name = readString();
            skipWhitespace();
            expect(':');
            skipWhitespace();
            JsonValue value = readValue(depth);
            fields.add(new JsonField(name.text(), value));
            skipWhitespace();
            if (index >= text.length()) {
                throw invalid();
            }
            char next = text.charAt(index);
            if (next == '}') {
                index++;
                return new JsonObject(fields);
            }
            if (next != ',') {
                throw invalid();
            }
            index++;
        }
    }

    private JsonArray readArray(int depth) {
        index++;
        List<JsonValue> items = new ArrayList<>();
        skipWhitespace();
        if (index < text.length() && text.charAt(index) == ']') {
            index++;
            return new JsonArray(items);
        }
        while (true) {
            skipWhitespace();
            items.add(readValue(depth));
            skipWhitespace();
            if (index >= text.length()) {
                throw invalid();
            }
            char next = text.charAt(index);
            if (next == ']') {
                index++;
                return new JsonArray(items);
            }
            if (next != ',') {
                throw invalid();
            }
            index++;
        }
    }

    private JsonString readString() {
        index++;
        StringBuilder builder = new StringBuilder();
        while (true) {
            if (index >= text.length()) {
                throw invalid();
            }
            char next = text.charAt(index);
            index++;
            switch (next) {
                case '"' -> {
                    return new JsonString(builder.toString());
                }
                case '\\' -> {
                    if (index >= text.length()) {
                        throw invalid();
                    }
                    char escaped = text.charAt(index);
                    index++;
                    switch (escaped) {
                        case '"' -> builder.append('"');
                        case '\\' -> builder.append('\\');
                        case '/' -> builder.append('/');
                        case 'b' -> builder.append('\b');
                        case 'f' -> builder.append('\f');
                        case 'n' -> builder.append('\n');
                        case 'r' -> builder.append('\r');
                        case 't' -> builder.append('\t');
                        case 'u' -> builder.append(readHexQuad());
                        default -> throw invalid();
                    }
                }
                default -> {
                    if (next < 0x20) {
                        throw invalid();
                    }
                    builder.append(next);
                }
            }
        }
    }

    private char readHexQuad() {
        int code = 0;
        for (int digit = 0; digit < 4; digit++) {
            if (index >= text.length()) {
                throw invalid();
            }
            int value = hexValue(text.charAt(index));
            if (value < 0) {
                throw invalid();
            }
            index++;
            code = code * 16 + value;
        }
        return (char) code;
    }

    private int hexValue(char digit) {
        if (digit >= '0' && digit <= '9') {
            return digit - '0';
        }
        if (digit >= 'a' && digit <= 'f') {
            return digit - 'a' + 10;
        }
        if (digit >= 'A' && digit <= 'F') {
            return digit - 'A' + 10;
        }
        return -1;
    }

    private JsonNumber readNumber() {
        int start = index;
        if (text.charAt(index) == '-') {
            index++;
        }
        if (index >= text.length()) {
            throw invalid();
        }
        char first = text.charAt(index);
        if (first == '0') {
            index++;
        } else if (first >= '1' && first <= '9') {
            index++;
            skipDigits();
        } else {
            throw invalid();
        }
        if (index < text.length() && text.charAt(index) == '.') {
            index++;
            if (index >= text.length() || !isDigit(text.charAt(index))) {
                throw invalid();
            }
            skipDigits();
        }
        if (index < text.length()
                && (text.charAt(index) == 'e' || text.charAt(index) == 'E')) {
            index++;
            if (index < text.length()
                    && (text.charAt(index) == '+' || text.charAt(index) == '-')) {
                index++;
            }
            if (index >= text.length() || !isDigit(text.charAt(index))) {
                throw invalid();
            }
            skipDigits();
        }
        String lexeme = text.substring(start, index);
        return new JsonNumber(Double.parseDouble(lexeme));
    }

    private void skipDigits() {
        while (index < text.length() && isDigit(text.charAt(index))) {
            index++;
        }
    }

    private boolean isDigit(char candidate) {
        return candidate >= '0' && candidate <= '9';
    }

    private void readLiteral(String literal) {
        if (index + literal.length() > text.length()) {
            throw invalid();
        }
        for (int offset = 0; offset < literal.length(); offset++) {
            if (text.charAt(index + offset) != literal.charAt(offset)) {
                throw invalid();
            }
        }
        index += literal.length();
    }

    private void expect(char expected) {
        if (index >= text.length() || text.charAt(index) != expected) {
            throw invalid();
        }
        index++;
    }

    private void skipWhitespace() {
        while (index < text.length()) {
            char next = text.charAt(index);
            if (next == ' ' || next == '\t' || next == '\n' || next == '\r') {
                index++;
            } else {
                return;
            }
        }
    }

    private InvalidJsonException invalid() {
        return new InvalidJsonException();
    }
}
