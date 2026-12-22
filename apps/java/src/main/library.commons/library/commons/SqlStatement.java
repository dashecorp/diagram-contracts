package library.commons;

import java.util.ArrayList;
import java.util.List;
import java.util.Set;

// faces.md, The SQL capability; data.md, How it is enforced: one statement is tokenised before
// SQLite sees it. Anything the analyser cannot read with certainty is refused.
final class SqlStatement {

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
        int semicolon = -1;
        for (int index = 0; index < tokens.size(); index++) {
            if (isSymbol(tokens.get(index), ";")) {
                if (semicolon >= 0 || index != tokens.size() - 1) {
                    throw new SqlCapabilityError("two statements in one text are refused");
                }
                semicolon = index;
            }
        }
        if (semicolon >= 0) {
            tokens.remove(semicolon);
        }
        if (tokens.isEmpty()) {
            throw new SqlCapabilityError("empty statement is refused");
        }
        validateKind(tokens.get(0));
        int placeholders = countPlaceholders(tokens);
        validateTables(tokens, ownedTables);
        return new SqlStatement(placeholders);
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
        return word.equalsIgnoreCase("WHERE")
                || word.equalsIgnoreCase("GROUP")
                || word.equalsIgnoreCase("ORDER")
                || word.equalsIgnoreCase("HAVING")
                || word.equalsIgnoreCase("LIMIT")
                || word.equalsIgnoreCase("OFFSET")
                || word.equalsIgnoreCase("WINDOW")
                || word.equalsIgnoreCase("RETURNING")
                || word.equalsIgnoreCase("UNION")
                || word.equalsIgnoreCase("EXCEPT")
                || word.equalsIgnoreCase("INTERSECT");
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
            if (name.equalsIgnoreCase(table)) {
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
            "WHERE", "GROUP", "ORDER", "HAVING", "LIMIT", "OFFSET", "JOIN", "INNER", "LEFT",
            "RIGHT", "FULL", "CROSS", "NATURAL", "OUTER", "ON", "USING", "UNION", "EXCEPT",
            "INTERSECT", "WINDOW", "RETURNING", "SET", "VALUES", "SELECT", "FROM", "AS", "AND",
            "OR", "NOT", "NULL", "IN", "INTO", "UPDATE", "DELETE", "INSERT", "WHEN", "THEN",
            "ELSE", "END", "BY", "ASC", "DESC", "EXISTS", "CASE"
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
            } else if (current == '?') {
                if (index + 1 < length && Character.isDigit(text.charAt(index + 1))) {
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
            } else if (Character.isDigit(current)) {
                int start = index;
                index++;
                while (index < length
                        && (Character.isDigit(text.charAt(index)) || text.charAt(index) == '.')) {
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

    private record Token(Kind kind, String text) {
    }
}
