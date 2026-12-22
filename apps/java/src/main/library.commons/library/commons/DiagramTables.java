package library.commons;

import java.util.List;

// docs/architecture/data.md, the diagram: every table the data page draws, for every owner.
final class DiagramTables {

    private static final List<String> TABLES = List.of(
            "catalogue_book",
            "catalogue_book_instance",
            "catalogue_outbox",
            "patrons",
            "patron_holds",
            "patron_overdue_checkouts",
            "books",
            "dailysheet_holds",
            "dailysheet_checkouts",
            "lending_outbox",
            "lending_receipts",
            "lending_dead_letters");

    private DiagramTables() {
    }

    static List<String> tables() {
        return TABLES;
    }
}
