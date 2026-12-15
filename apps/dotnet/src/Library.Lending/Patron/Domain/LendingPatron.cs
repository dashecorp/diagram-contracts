using BookId = Library.Catalogue.BookId;
using BookType = Library.Catalogue.BookType;
using Library.Commons;

namespace Library.Lending.Patron;

// The patron aggregate, PatronType, Hold, and the hold policies.

// An enumeration class, not an enum: Regular and Researcher are the only values (a cast integer
// cannot make a third), and Of is the one way in from text.
public sealed record PatronType
{
    private PatronType(string value)
    {
        Value = value;
    }

    public string Value { get; }

    public static PatronType Regular { get; } = new PatronType("Regular");

    public static PatronType Researcher { get; } = new PatronType("Researcher");

    public static Result<PatronType, ValidationError> Of(string input)
    {
        if (input == Regular.Value) return Regular;
        if (input == Researcher.Value) return Researcher;
        return new ValidationError("patronType", "patron type must be Regular or Researcher");
    }

    public override string ToString() => Value;
}

public sealed record Hold(BookId BookId, LibraryBranchId LibraryBranchId, long? Till);

internal sealed record OverdueCheckout(BookId BookId, LibraryBranchId LibraryBranchId);

internal sealed record HoldPlacement(
    LendingPatron Patron,
    BookPlacedOnHold BookPlacedOnHold,
    MaximumNumberOfHoldsReached? MaximumNumberOfHoldsReached);

internal sealed record CancelledHold(LendingPatron Patron, Hold Hold);

internal sealed record LendingPatron(
    PatronId PatronId,
    PatronType PatronType,
    IReadOnlyList<Hold> Holds,
    IReadOnlyList<OverdueCheckout> OverdueCheckouts,
    long Version)
{
    private const int MaximumHolds = 5;

    public static LendingPatron NewPatron(PatronId patronId, PatronType patronType)
    {
        return new LendingPatron(
            patronId,
            patronType,
            Array.Empty<Hold>(),
            Array.Empty<OverdueCheckout>(),
            0);
    }

    // S-3 first, then the four policies in the order both apps share, so both report the same
    // first rejection: restricted, overdue, maximum, open ended.
    public static Result<HoldPlacement, HoldRejection> PlaceOnHold(
        LendingPatron patron,
        BookForHold book,
        long? till)
    {
        if (ContainsBook(patron.Holds, book.BookId))
        {
            return new HoldRejection("patron already holds this book");
        }

        string?[] rejections = new string?[]
        {
            RestrictedBookPolicy(patron, book),
            OverdueCheckoutsPolicy(patron, book),
            MaximumHoldsPolicy(patron),
            OpenEndedHoldPolicy(patron, till),
        };
        foreach (string? rejection in rejections)
        {
            if (rejection is not null)
            {
                return new HoldRejection(rejection);
            }
        }

        List<Hold> holds = new List<Hold>(patron.Holds);
        holds.Add(new Hold(book.BookId, book.LibraryBranchId, till));
        LendingPatron updated = patron with { Holds = holds, Version = patron.Version + 1 };
        BookPlacedOnHold placed = new BookPlacedOnHold(
            patron.PatronId,
            book.BookId,
            book.LibraryBranchId,
            till);
        // S12/F11: only a regular patron reaching exactly five gets the warning.
        MaximumNumberOfHoldsReached? maximum =
            patron.PatronType == PatronType.Regular && holds.Count == MaximumHolds
                ? new MaximumNumberOfHoldsReached(patron.PatronId, MaximumHolds)
                : null;
        return new HoldPlacement(updated, placed, maximum);
    }

    // S19: the duplicate-hold compensation removes only the second patron's hold, and only if present.
    public static CancelledHold? CancelHold(LendingPatron patron, BookId bookId)
    {
        List<Hold> holds = new List<Hold>();
        Hold? removed = null;
        foreach (Hold hold in patron.Holds)
        {
            if (removed is null && hold.BookId == bookId)
            {
                removed = hold;
            }
            else
            {
                holds.Add(hold);
            }
        }

        if (removed is null) return null;
        LendingPatron updated = patron with { Holds = holds, Version = patron.Version + 1 };
        return new CancelledHold(updated, removed);
    }

    private static bool ContainsBook(IReadOnlyList<Hold> holds, BookId bookId)
    {
        foreach (Hold hold in holds)
        {
            if (hold.BookId == bookId) return true;
        }

        return false;
    }

    // S4: policy 1.
    private static string? RestrictedBookPolicy(LendingPatron patron, BookForHold book)
    {
        if (patron.PatronType == PatronType.Regular && book.BookType == BookType.Restricted)
        {
            return "Regular patrons cannot hold restricted books";
        }

        return null;
    }

    // S7/S8: policy 2, for every patron type, at the book's branch.
    private static string? OverdueCheckoutsPolicy(LendingPatron patron, BookForHold book)
    {
        int atBranch = 0;
        foreach (OverdueCheckout checkout in patron.OverdueCheckouts)
        {
            if (checkout.LibraryBranchId == book.LibraryBranchId) atBranch += 1;
        }

        if (atBranch >= 2) return "cannot place on hold when there are overdue checkouts";
        return null;
    }

    // S6: policy 3, for regular patrons only.
    private static string? MaximumHoldsPolicy(LendingPatron patron)
    {
        if (patron.PatronType == PatronType.Regular && patron.Holds.Count >= MaximumHolds)
        {
            return "patron cannot hold more books";
        }

        return null;
    }

    // S9: policy 4.
    private static string? OpenEndedHoldPolicy(LendingPatron patron, long? till)
    {
        if (patron.PatronType == PatronType.Regular && till is null)
        {
            return "regular patron cannot place open ended holds";
        }

        return null;
    }
}

// The rejections live in the domain, because the domain's policies return them.
public abstract record PlaceOnHoldRejection
{
    private protected PlaceOnHoldRejection()
    {
    }
}

public sealed record HoldRejection(string Reason) : PlaceOnHoldRejection;
