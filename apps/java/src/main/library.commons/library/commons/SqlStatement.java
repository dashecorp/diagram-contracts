package library.commons;

import java.util.ArrayList;
import java.util.List;
import java.util.Set;

// faces.md, The SQL capability; data.md, How it is enforced: one statement is tokenised before
// SQLite sees it. Anything the analyser cannot read with certainty is refused.
final class SqlStatement {

    private static final String ROLLBACK = "ROLLBACK";
    private static final String CHANGES = "changes";
    private static final String TOTAL_CHANGES = "total_changes";
    private static final String LAST_INSERT_ROWID = "last_insert_rowid";
    private static final char SEMICOLON = ';';

    private final int placeholders;

    private SqlStatement(int placeholders) {
        this.placeholders = placeholders;
    }

    int placeholders() {
        return placeholders;
    }

    static SqlStatement analyse(String text, Set<String> ownedTables) {
        if (text == null) {
            throw new SqlCapabilityError("statement is required");
        }
        List<Token> tokens = tokenise(text);
        if (tokens.isEmpty()) {
            throw new SqlCapabilityError("empty statement is refused");
        }
        validateNoRollback(tokens);
        validateNoConnectionCounters(tokens);
        validateKind(tokens.get(0));
        validateTableNames(tokens, ownedTables);
        int placeholders = countPlaceholders(tokens);
        validateTables(tokens, ownedTables);
        return new SqlStatement(placeholders);
    }

    private static void validateKind(Token first) {
        if (first.kind() != Kind.WORD) {
            throw new SqlCapabilityError("statement must start with SELECT, INSERT, UPDATE or DELETE");
        }
        String word = first.text();
        if (sameWord(word, "SELECT")
                || sameWord(word, "INSERT")
                || sameWord(word, "UPDATE")
                || sameWord(word, "DELETE")) {
            return;
        }
        throw new SqlCapabilityError("statement kind is refused: " + word);
    }

    // faces.md, The SQL capability: the word ROLLBACK is refused wherever it stands, in any
    // case of its letters, before the database sees the statement.
    private static void validateNoRollback(List<Token> tokens) {
        for (Token token : tokens) {
            if (token.kind() == Kind.WORD && sameWord(token.text(), ROLLBACK)) {
                throw new SqlCapabilityError("the word ROLLBACK is refused");
            }
        }
    }

    // faces.md, The SQL capability: a read of the connection's counters counts other owners'
    // writes too, so each counter function is refused wherever its word stands, in any case of
    // its letters, when the next token is an opening parenthesis.
    private static void validateNoConnectionCounters(List<Token> tokens) {
        for (int index = 0; index < tokens.size(); index++) {
            Token token = tokens.get(index);
            if (token.kind() != Kind.WORD || !isConnectionCounter(token.text())) {
                continue;
            }
            int next = index + 1;
            if (next < tokens.size() && isSymbol(tokens.get(next), "(")) {
                throw new SqlCapabilityError(
                        "the connection's counters are refused: " + token.text());
            }
        }
    }

    private static boolean isConnectionCounter(String word) {
        return sameWord(word, CHANGES)
                || sameWord(word, TOTAL_CHANGES)
                || sameWord(word, LAST_INSERT_ROWID);
    }

    // faces.md, The SQL capability; data.md, the diagram: a word that names a table of the data
    // page its owner does not own is refused wherever it stands, in any case of its letters.
    private static void validateTableNames(List<Token> tokens, Set<String> ownedTables) {
        for (Token token : tokens) {
            if (token.kind() == Kind.WORD && isForeignTable(token.text(), ownedTables)) {
                throw new SqlCapabilityError("table is not owned by this capability: " + token.text());
            }
        }
    }

    private static boolean isForeignTable(String word, Set<String> ownedTables) {
        return isDiagramTable(word) && !isOwned(word, ownedTables);
    }

    private static boolean isDiagramTable(String word) {
        for (String table : DiagramTables.tables()) {
            if (sameWord(word, table)) {
                return true;
            }
        }
        return false;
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

    // data.md, How it is enforced; faces.md, The SQL capability: every table named in a table
    // position must be one of the owner's tables, and any table position the analyser cannot read
    // is refused. A FROM list is followed within its own parenthesis depth until its closing clause.
    private static void validateTables(List<Token> tokens, Set<String> ownedTables) {
        validateDepth(tokens, 0, tokens.size(), ownedTables, true);
    }

    private static void validateDepth(List<Token> tokens, int start, int end,
            Set<String> ownedTables, boolean statementStart) {
        boolean inFromList = false;
        int index = start;
        while (index < end) {
            Token token = tokens.get(index);
            if (isSymbol(token, "(")) {
                int close = closingParenthesis(tokens, index, end);
                validateDepth(tokens, index + 1, close, ownedTables, false);
                index = close + 1;
                continue;
            }
            if (isSymbol(token, ")")) {
                throw new SqlCapabilityError("unbalanced parenthesis is refused");
            }
            if (isKeyword(token, "FROM")) {
                index = consumeTable(tokens, index + 1, end, ownedTables);
                inFromList = true;
                continue;
            }
            if (isKeyword(token, "JOIN")) {
                index = consumeTable(tokens, index + 1, end, ownedTables);
                continue;
            }
            if (inFromList && isSymbol(token, ",")) {
                index = consumeTable(tokens, index + 1, end, ownedTables);
                continue;
            }
            if (isKeyword(token, "INTO")) {
                index = consumeTable(tokens, index + 1, end, ownedTables);
                continue;
            }
            if (statementStart && index == start && isKeyword(token, "UPDATE")) {
                index = consumeTable(tokens, index + 1, end, ownedTables);
                continue;
            }
            if (isKeyword(token, "IN") && !nextIsOpenParenthesis(tokens, index, end)) {
                index = consumeTable(tokens, index + 1, end, ownedTables);
                continue;
            }
            if (inFromList && endsFromList(token)) {
                inFromList = false;
            }
            index++;
        }
    }

    private static int closingParenthesis(List<Token> tokens, int open, int end) {
        int depth = 0;
        for (int index = open; index < end; index++) {
            Token token = tokens.get(index);
            if (isSymbol(token, "(")) {
                depth++;
            } else if (isSymbol(token, ")")) {
                depth--;
                if (depth == 0) {
                    return index;
                }
            }
        }
        throw new SqlCapabilityError("unclosed parenthesis is refused");
    }

    private static boolean nextIsOpenParenthesis(List<Token> tokens, int index, int end) {
        int next = index + 1;
        return next < end && isSymbol(tokens.get(next), "(");
    }

    private static boolean endsFromList(Token token) {
        if (token.kind() != Kind.WORD) {
            return false;
        }
        String word = token.text();
        return sameWord(word, "WHERE")
                || sameWord(word, "GROUP")
                || sameWord(word, "ORDER")
                || sameWord(word, "HAVING")
                || sameWord(word, "LIMIT")
                || sameWord(word, "RETURNING")
                || sameWord(word, "UNION")
                || sameWord(word, "EXCEPT")
                || sameWord(word, "INTERSECT");
    }

    private static int consumeTable(List<Token> tokens, int index, int end,
            Set<String> ownedTables) {
        int afterTable = validateTable(tokens, index, end, ownedTables);
        return skipAlias(tokens, afterTable, end);
    }

    private static int validateTable(List<Token> tokens, int index, int end,
            Set<String> ownedTables) {
        if (index >= end) {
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
        if (next < end && isSymbol(tokens.get(next), ".")) {
            throw new SqlCapabilityError("qualified table names are refused");
        }
        return next;
    }

    private static boolean isOwned(String name, Set<String> ownedTables) {
        for (String table : ownedTables) {
            if (sameWord(name, table)) {
                return true;
            }
        }
        return false;
    }

    private static int skipAlias(List<Token> tokens, int index, int end) {
        if (index >= end) {
            return index;
        }
        if (isKeyword(tokens.get(index), "AS")) {
            if (index + 1 >= end || tokens.get(index + 1).kind() != Kind.WORD) {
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
            "WHERE", "GROUP", "ORDER", "HAVING", "LIMIT", "JOIN", "INNER", "LEFT",
            "RIGHT", "FULL", "CROSS", "NATURAL", "OUTER", "ON", "USING", "UNION", "EXCEPT",
            "INTERSECT", "RETURNING", "SET", "VALUES", "SELECT", "FROM", "AS", "AND",
            "OR", "NOT", "NULL", "IN", "INTO", "UPDATE", "DELETE", "INSERT", "WHEN", "THEN",
            "ELSE", "END", "BY", "ASC", "DESC", "EXISTS", "CASE"
        };
        for (String keyword : reserved) {
            if (sameWord(word, keyword)) {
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
            if (current > 0x7F) {
                throw new SqlCapabilityError("statement text cannot be analysed at position " + index);
            }
            if (Character.isWhitespace(current)) {
                index++;
            } else if (current == '\'') {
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
                tokens.add(new Token(Kind.TEXT, value.toString()));
            } else if (current == '"' || current == '`' || current == '[') {
                throw new SqlCapabilityError("quoted identifiers are refused");
            } else if (current == SEMICOLON) {
                throw new SqlCapabilityError("a statement holds no semicolon");
            } else if (current == '?') {
                if (index + 1 < length && isAsciiDigit(text.charAt(index + 1))) {
                    throw new SqlCapabilityError("numbered placeholders are refused");
                }
                index++;
                tokens.add(new Token(Kind.PLACEHOLDER, "?"));
            } else if ((current == '-' && index + 1 < length && text.charAt(index + 1) == '-')
                    || (current == '/' && index + 1 < length && text.charAt(index + 1) == '*')) {
                throw new SqlCapabilityError("comments are refused");
            } else if (isWordStart(current)) {
                int start = index;
                index++;
                while (index < length && isWordPart(text.charAt(index))) {
                    index++;
                }
                tokens.add(new Token(Kind.WORD, text.substring(start, index)));
            } else if (isAsciiDigit(current)) {
                int start = index;
                index++;
                while (index < length
                        && (isAsciiDigit(text.charAt(index)) || text.charAt(index) == '.')) {
                    index++;
                }
                tokens.add(new Token(Kind.NUMBER, text.substring(start, index)));
            } else if (isSymbolChar(current)) {
                index++;
                tokens.add(new Token(Kind.SYMBOL, String.valueOf(current)));
            } else {
                throw new SqlCapabilityError("statement text cannot be analysed at position " + index);
            }
        }
        return tokens;
    }

    private static boolean isAsciiLetter(char value) {
        return (value >= 'A' && value <= 'Z') || (value >= 'a' && value <= 'z');
    }

    private static boolean isAsciiDigit(char value) {
        return value >= '0' && value <= '9';
    }

    private static boolean isWordStart(char value) {
        return isAsciiLetter(value) || value == '_';
    }

    private static boolean isWordPart(char value) {
        return isAsciiLetter(value) || isAsciiDigit(value) || value == '_';
    }

    private static String lowerAscii(String text) {
        char[] letters = text.toCharArray();
        for (int index = 0; index < letters.length; index++) {
            char letter = letters[index];
            if (letter >= 'A' && letter <= 'Z') {
                letters[index] = (char) (letter + ('a' - 'A'));
            }
        }
        return new String(letters);
    }

    private static boolean sameWord(String left, String right) {
        String loweredLeft = lowerAscii(left);
        String loweredRight = lowerAscii(right);
        return loweredLeft.equals(loweredRight);
    }

    private static boolean isSymbolChar(char value) {
        return "( ),.*+-/%=<>!|".indexOf(value) >= 0;
    }

    private static boolean isKeyword(Token token, String word) {
        return token.kind() == Kind.WORD && sameWord(token.text(), word);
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

    private record Token(Kind kind, String text) {
    }
}
