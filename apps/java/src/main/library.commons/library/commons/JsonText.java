package library.commons;

// docs/verification/flow-recordings.md "Reading a flow recording": a record's words are JSON strings
// and a control character below 0x20 is escaped.
public final class JsonText {

    private static final String HEX_DIGITS = "0123456789abcdef";

    private JsonText() {
    }

    public static String quote(String text) {
        StringBuilder quoted = new StringBuilder();
        quoted.append('"');
        for (int position = 0; position < text.length(); position++) {
            char character = text.charAt(position);
            if (character == '"') {
                quoted.append("\\\"");
            } else if (character == '\\') {
                quoted.append("\\\\");
            } else if (character < 0x20) {
                quoted.append("\\u00");
                quoted.append(HEX_DIGITS.charAt((character >> 4) & 0xF));
                quoted.append(HEX_DIGITS.charAt(character & 0xF));
            } else {
                quoted.append(character);
            }
        }
        quoted.append('"');
        return quoted.toString();
    }
}
