using BookId = Library.Catalogue.BookId;
using Library.Commons;

namespace Library.Lending.Patron;

// The patron component talks to the outside only through these ports.
internal interface Patrons
{
    LendingPatron? Find(PatronId patronId);

    void Insert(LendingPatron patron);

    void Save(LendingPatron patron, long expectedVersion);
}

internal delegate BookForHold? FindAvailableBook(BookId bookId);

internal sealed record ApplicationPorts(
    Patrons Patrons,
    FindAvailableBook FindAvailableBook,
    Publisher Publish,
    Clock Clock,
    IdGenerator Ids,
    FlowRecorder Recorder);

public sealed record CreatePatronInput(PatronType PatronType);

// HoldDays is any JSON number, as in the Node app, so both apps refuse a fraction or an out-of-range
// value the same way: after the correlation id is taken (W9), as a ValidationError on holdDays (S11).
public sealed record PlaceOnHoldInput(PatronId PatronId, BookId BookId, double? HoldDays);

public sealed record RejectedHoldInput(ValidationError Error) : PlaceOnHoldRejection;
