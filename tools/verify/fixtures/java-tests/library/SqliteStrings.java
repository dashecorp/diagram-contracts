package library;

// Review of dc#380, P2-2, negative control for JAVA-sqlite (junit-sqlite-jdbc-review.md 7.2.4, 7.2.5): five constants
// the class check refuses, and the reviewed URL forms beside them, which pass. Compiled and class-checked, never run.
final class SqliteStrings {
    private SqliteStrings() {
    }

    static String[] refused() {
        return new String[] {
            "jdbc:sqlite::memory:?enable_load_extension=true",
            "jdbc:sqlite::resource:http://example.invalid/db",
            "jdbc:h2:mem:",
            "select load_extension(1)",
            "org.sqlite.lib.path",
        };
    }

    static String[] allowed(String path) {
        return new String[] {"jdbc:sqlite::memory:", "jdbc:sqlite:" + path};
    }
}
