package library.catalogue;

// add-book-instance.md, Inputs and rejections check 4: an unknown ISBN rejection names the ISBN.
public record UnknownIsbn(String isbn) implements AddBookInstanceRejection {
}
