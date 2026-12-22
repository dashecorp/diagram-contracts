package library.catalogue;

// faces.md, catalogue Java names: the raw texts of the AddBook command.
public record AddBookInput(String isbn, String title, String author) {
}
