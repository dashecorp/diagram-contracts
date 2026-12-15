using System.Globalization;
using Library.Commons;

namespace Library.Lending.Patron;

// Take the correlation id, validate the end, find the patron and an available copy,
// apply the patron's policies, then store and announce. A rejection that names the copy publishes
// BookHoldFailed.
internal static class PlaceOnHoldUseCase
{
    private const long Day = 86_400_000;

    // Without a bound a request for millions of days makes Till an unsafe
    // integer that every later read of the patron refuses (J07-3 review R1).
    private const int MaximumHoldDays = 365;

    public static Result<BookPlacedOnHold, PlaceOnHoldRejection> Run(
        PlaceOnHoldInput input,
        ApplicationPorts ports)
    {
        // Take the correlation id before validating anything, in the same order as the Node app.
        string correlationId = ports.Ids.Next();
        int? days = null;
        if (input.HoldDays is double requested)
        {
            if (!IsWholeNumberOfDays(requested)) return Rejected();
            days = (int)requested;
        }

        LendingPatron? patron = ports.Patrons.Find(input.PatronId);
        if (patron is null)
        {
            return new HoldRejection("patron not found");
        }

        BookForHold? book = ports.FindAvailableBook(input.BookId);
        if (book is null)
        {
            PatronPublish.BookHoldFailed(
                ports,
                new BookHoldFailed(
                    patron.PatronId,
                    input.BookId,
                    null,
                    "book is not available"),
                correlationId);
            return new HoldRejection("book is not available");
        }

        // Compute the end after the book check, in the same order as the Node app.
        long? till = null;
        if (days is int holdDays)
        {
            long now = ports.Clock.Now();
            // Events carry Till only inside the safe-integer range both apps share (Event.cs).
            if (holdDays > (Events.MaxSafeInteger - now) / Day) return Rejected();
            till = now + holdDays * Day;
        }

        Result<HoldPlacement, HoldRejection> placed = LendingPatron.PlaceOnHold(patron, book, till);
        if (!placed.IsOk)
        {
            PatronPublish.BookHoldFailed(
                ports,
                new BookHoldFailed(
                    patron.PatronId,
                    book.BookId,
                    book.LibraryBranchId,
                    placed.Error.Reason),
                correlationId);
            return placed.Error;
        }

        HoldPlacement placement = placed.Value;
        ports.Patrons.Save(placement.Patron, patron.Version);
        PatronPublish.BookPlacedOnHold(ports, placement.BookPlacedOnHold, correlationId);
        if (placement.MaximumNumberOfHoldsReached is MaximumNumberOfHoldsReached maximum)
        {
            PatronPublish.MaximumNumberOfHoldsReached(ports, maximum, correlationId);
        }

        return placement.BookPlacedOnHold;
    }

    private static Result<BookPlacedOnHold, PlaceOnHoldRejection> Rejected()
    {
        return new RejectedHoldInput(new ValidationError(
            "holdDays",
            "holdDays must be a whole number from 1 to " + MaximumHoldDays.ToString(CultureInfo.InvariantCulture)));
    }

    private static bool IsWholeNumberOfDays(double value)
    {
        if (double.IsNaN(value) || double.IsInfinity(value)) return false;
        if (value < 1) return false;
        if (value > MaximumHoldDays) return false;
        return Math.Floor(value) == value;
    }
}
