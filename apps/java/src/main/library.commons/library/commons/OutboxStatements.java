package library.commons;

// adr 0009, SQL, files, events: a module's database factory owns the statements that name its
// outbox table and passes them to the commons runtime as one record.
public record OutboxStatements(
        String appendRow,
        String unsentRows,
        String rowByEventId,
        String markRowSent,
        String storeRowDeliveryState) {
}
