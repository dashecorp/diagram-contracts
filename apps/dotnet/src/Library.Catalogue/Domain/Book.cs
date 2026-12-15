using Library.Commons;

namespace Library.Catalogue;

// The catalogue's value objects and shapes: BookId and BookType reject anything else, so a checked value
// is the only kind the use cases can build.
public sealed record BookId
{
    private BookId(string value)
    {
        Value = value;
    }

    public string Value { get; }

    public static Result<BookId, ValidationError> Of(string input)
    {
        Result<string, ValidationError> trimmed = Results.TrimmedNonEmpty("bookId", input);
        if (!trimmed.IsOk)
        {
            return trimmed.Error;
        }

        // The value is branded only after the input has been validated.
        return new BookId(trimmed.Value);
    }

    public override string ToString() => Value;
}

// An enumeration class, not an enum, for the reason above: a cast integer cannot make a third type.
public sealed record BookType
{
    private BookType(string value)
    {
        Value = value;
    }

    public static BookType Restricted { get; } = new BookType("Restricted");

    public static BookType Circulating { get; } = new BookType("Circulating");

    public string Value { get; }

    public static Result<BookType, ValidationError> Of(string input)
    {
        if (input == "Restricted") return Restricted;
        if (input == "Circulating") return Circulating;
        return new ValidationError("bookType", "book type must be Restricted or Circulating");
    }

    public override string ToString() => Value;
}

public sealed record Book(BookId Id, Isbn Isbn, string Title, string Author);

public sealed record BookInstance(BookId Id, Isbn Isbn, BookType BookType, LibraryBranchId LibraryBranchId);

// The one home of the title and author rules (P9-3 review L2).
internal static class BookDetails
{
    public static Result<string, ValidationError> TitleOf(string input) => Results.TrimmedNonEmpty("title", input);

    public static Result<string, ValidationError> AuthorOf(string input) => Results.TrimmedNonEmpty("author", input);
}
