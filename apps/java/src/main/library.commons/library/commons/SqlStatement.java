package library.commons;

import java.util.ArrayList;
import java.util.List;
import java.util.Set;

// Faces.md, The SQL capability; data.md, How it is enforced (rules 3 and 5): one statement is
// tokenised before SQLite sees it. Anything the analyser cannot read with certainty is refused.
final class SqlStatement {

    private final int placeholders;
    private final String executable;

    private SqlStatement(int placeholders, String executable) {
        this.placeholders = placeholders;
        this.executable = executable;
    }

    int placeholders() {
        return placeholders;
    }

    String executable() {
        return executable;
    }

    static SqlStatement analyse(String text, Set<String> ownedTables) {
        if (text == null) {
            throw new SqlCapabilityError("statement is required");
        }
        List<Token> tokens = tokenise(text);
        int semicolon = -1;
        for (int index = 0; index < tokens.size(); index++) {
            if (isSymbol(tokens.get(index), ";")) {
                if (semicolon >= 0 || index != tokens.size() - 1) {
                    throw new SqlCapabilityError("two statements in one text are refused");
                }
                semicolon = index;
            }
        }
        if (semicolon == tokens.size() - 1) {
            tokens.remove(semicolon);
        }
        if (tokens.isEmpty()) {
            throw new SqlCapabilityError("empty statement is refused");
        }
        validateKind(tokens.get(0));
        int placeholders = countPlaceholders(tokens);
        validateTables(tokens, ownedTables);
        return new SqlStatement(placeholders, quoteReservedAlias(text, tokens));
    }

    // SQLite 3.54 reserves NOTHING, so an alias with that word is quoted for the database only;
    // the statement text from the caller is still analysed with quoted identifiers refused.
    private static String quoteReservedAlias(String text, List<Token> tokens) {
        StringBuilder changed = null;
        int copiedFrom = 0;
        for (int index = 1; index < tokens.size(); index++) {
            Token token = tokens.get(index);
            if (token.kind() != Kind.WORD || !token.text().equalsIgnoreCase("NOTHING")) {
                continue;
            }
            Token previous = tokens.get(index - 1);
            if (previous.kind() != Kind.WORD || !previous.text().equalsIgnoreCase("AS")) {
                continue;
            }
            if (changed == null) {
                changed = new StringBuilder();
            }
            changed.append(text, copiedFrom, token.start());
            changed.append('"').append(token.text()).append('"');
            copiedFrom = token.end();
        }
        if (changed == null) {
            return text;
        }
        changed.append(text, copiedFrom, text.length());
        return changed.toString();
    }

    private static void validateKind(Token first) {
        if (first.kind() != Kind.WORD) {
            throw new SqlCapabilityError("statement must start with SELECT, INSERT, UPDATE or DELETE");
        }
        String word = first.text();
        if (word.equalsIgnoreCase("SELECT")
                || word.equalsIgnoreCase("INSERT")
                || word.equalsIgnoreCase("UPDATE")
                || word.equalsIgnoreCase("DELETE")) {
            return;
        }
        throw new SqlCapabilityError("statement kind is refused: " + word);
    }

    private static int countPlaceholders(List<Token> tokens) {
        int count = 0;
        for (Token token : tokens) {
            if (token.kind() == Kind.PLACEHOLDER) {
                count++;
            }
        }
        return count;
    }

    // data.md, How it is enforced; faces.md, The SQL capability: every table named in a table position
    // must be one of the owner's tables, and any table position the analyser cannot read is refused.
    private static void validateTables(List<Token> tokens, Set<String> ownedTables) {
        int index = 0;
        while (index < tokens.size()) {
            Token token = tokens.get(index);
            if (isKeyword(token, "FROM")) {
                index = validateFromList(tokens, index + 1, ownedTables) - 1;
            } else if (isKeyword(token, "JOIN")) {
                index = skipAlias(tokens, validateTable(tokens, index + 1, ownedTables)) - 1;
            } else if (isKeyword(token, "INTO")) {
                index = validateTable(tokens, index + 1, ownedTables) - 1;
            } else if (index == 0 && isKeyword(token, "UPDATE")) {
                index = validateTable(tokens, index + 1, ownedTables) - 1;
            }
            index++;
        }
    }

    private static int validateFromList(List<Token> tokens, int index, Set<String> ownedTables) {
        int current = skipAlias(tokens, validateTable(tokens, index, ownedTables));
        while (current < tokens.size() && isSymbol(tokens.get(current), ",")) {
            current = skipAlias(tokens, validateTable(tokens, current + 1, ownedTables));
        }
        return current;
    }

    private static int validateTable(List<Token> tokens, int index, Set<String> ownedTables) {
        if (index >= tokens.size()) {
            throw new SqlCapabilityError("table name is missing");
        }
        Token token = tokens.get(index);
        if (token.kind() != Kind.WORD) {
            throw new SqlCapabilityError("table position is not a plain table name");
        }
        if (!isOwned(token.text(), ownedTables)) {
            throw new SqlCapabilityError("table is not owned by this capability: " + token.text());
        }
        int next = index + 1;
        if (next < tokens.size() && isSymbol(tokens.get(next), ".")) {
            throw new SqlCapabilityError("qualified table names are refused");
        }
        return next;
    }

    private static boolean isOwned(String name, Set<String> ownedTables) {
        for (String table : ownedTables) {
            if (name.equalsIgnoreCase(table)) {
                return true;
            }
        }
        return false;
    }

    private static int skipAlias(List<Token> tokens, int index) {
        if (index >= tokens.size()) {
            return index;
        }
        if (isKeyword(tokens.get(index), "AS")) {
            if (index + 1 >= tokens.size() || tokens.get(index + 1).kind() != Kind.WORD) {
                throw new SqlCapabilityError("alias after AS is missing");
            }
            return index + 2;
        }
        Token token = tokens.get(index);
        if (token.kind() == Kind.WORD && !isReserved(token.text())) {
            return index + 1;
        }
        return index;
    }

    private static boolean isReserved(String word) {
        String[] reserved = {
            "WHERE", "GROUP", "ORDER", "HAVING", "LIMIT", "OFFSET", "JOIN", "INNER", "LEFT",
            "RIGHT", "FULL", "CROSS", "NATURAL", "OUTER", "ON", "USING", "UNION", "EXCEPT",
            "INTERSECT", "WINDOW", "RETURNING", "SET", "VALUES", "SELECT", "FROM", "AS", "AND",
            "OR", "NOT", "NULL", "INTO", "UPDATE", "DELETE", "INSERT", "WHEN", "THEN", "ELSE",
            "END", "BY", "ASC", "DESC", "EXISTS", "CASE"
        };
        for (String keyword : reserved) {
            if (word.equalsIgnoreCase(keyword)) {
                return true;
            }
        }
        return false;
    }

    private static List<Token> tokenise(String text) {
        List<Token> tokens = new ArrayList<>();
        int index = 0;
        int length = text.length();
        while (index < length) {
            char current = text.charAt(index);
            if (Character.isWhitespace(current)) {
                index++;
            } else if (current == '\'') {
                int start = index;
                StringBuilder value = new StringBuilder();
                index++;
                boolean closed = false;
                while (index < length) {
                    char next = text.charAt(index);
                    if (next == '\'') {
                        if (index + 1 < length && text.charAt(index + 1) == '\'') {
                            value.append('\'');
                            index += 2;
                        } else {
                            index++;
                            closed = true;
                            break;
                        }
                    } else {
                        value.append(next);
                        index++;
                    }
                }
                if (!closed) {
                    throw new SqlCapabilityError("unterminated text literal");
                }
                tokens.add(new Token(Kind.TEXT, value.toString(), start, index));
            } else if (current == '"' || current == '`' || current == '[') {
                throw new SqlCapabilityError("quoted identifiers are refused");
            } else if (current == '?') {
                if (index + 1 < length && Character.isDigit(text.charAt(index + 1))) {
                    throw new SqlCapabilityError("numbered placeholders are refused");
                }
                int start = index;
                index++;
                tokens.add(new Token(Kind.PLACEHOLDER, "?", start, index));
            } else if ((current == '-' && index + 1 < length && text.charAt(index + 1) == '-')
                    || (current == '/' && index + 1 < length && text.charAt(index + 1) == '*')) {
                throw new SqlCapabilityError("comments are refused");
            } else if (isWordStart(current)) {
                int start = index;
                index++;
                while (index < length && isWordPart(text.charAt(index))) {
                    index++;
                }
                tokens.add(new Token(Kind.WORD, text.substring(start, index), start, index));
            } else if (Character.isDigit(current)) {
                int start = index;
                index++;
                while (index < length
                        && (Character.isDigit(text.charAt(index)) || text.charAt(index) == '.')) {
                    index++;
                }
                tokens.add(new Token(Kind.NUMBER, text.substring(start, index), start, index));
            } else if (isSymbolChar(current)) {
                int start = index;
                index++;
                tokens.add(new Token(Kind.SYMBOL, String.valueOf(current), start, index));
            } else {
                throw new SqlCapabilityError("statement text cannot be analysed at position " + index);
            }
        }
        return tokens;
    }

    private static boolean isWordStart(char value) {
        return Character.isLetter(value) || value == '_';
    }

    private static boolean isWordPart(char value) {
        return Character.isLetterOrDigit(value) || value == '_' || value == '$';
    }

    private static boolean isSymbolChar(char value) {
        return "( ),.*+-/%=<>!|".indexOf(value) >= 0;
    }

    private static boolean isKeyword(Token token, String word) {
        return token.kind() == Kind.WORD && token.text().equalsIgnoreCase(word);
    }

    private static boolean isSymbol(Token token, String symbol) {
        return token.kind() == Kind.SYMBOL && token.text().equals(symbol);
    }

    private enum Kind {
        WORD,
        NUMBER,
        TEXT,
        PLACEHOLDER,
        SYMBOL
    }

    private record Token(Kind kind, String text, int start, int end) {
    }
}
