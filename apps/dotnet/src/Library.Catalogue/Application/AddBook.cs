using Library.Commons;

namespace Library.Catalogue;

// Both ports must reject the same input with the same field.
internal static class AddBookUseCase
{
    public static Result<Book, ValidationError> Run(AddBookInput input, ApplicationPorts ports)
    {
        Result<Isbn, ValidationError> isbn = Isbn.Of(input.Isbn);
        if (!isbn.IsOk) return isbn.Error;

        Result<string, ValidationError> title = BookDetails.TitleOf(input.Title);
        if (!title.IsOk) return title.Error;

        Result<string, ValidationError> author = BookDetails.AuthorOf(input.Author);
        if (!author.IsOk) return author.Error;

        BookId id = Results.ValueOrThrow(BookId.Of(ports.Ids.Next()));
        Book book = new Book(id, isbn.Value, title.Value, author.Value);
        ports.Books.AddBook(book);
        return book;
    }
}
