package library.catalogue;

// faces.md, catalogue Java names: the stored book exposed by addBook and findBook.
public record Book(BookId id, Isbn isbn, String title, String author) {
}
