package library.catalogue;

// faces.md, catalogue Java names: the raw texts of the AddBookInstance command.
public record AddBookInstanceInput(String isbn, String bookType, String libraryBranchId) {
}
