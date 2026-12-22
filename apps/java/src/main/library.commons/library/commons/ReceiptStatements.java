package library.commons;

// adr 0009, SQL, files, events: a module's database factory owns the statements that name its
// receipts table and passes them to the commons runtime as one record.
public record ReceiptStatements(
        String findReceipt,
        String addReceipt) {
}
