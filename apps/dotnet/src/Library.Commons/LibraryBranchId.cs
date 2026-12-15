namespace Library.Commons;

public sealed record LibraryBranchId
{
    private LibraryBranchId(string value)
    {
        Value = value;
    }

    public string Value { get; }

    public static Result<LibraryBranchId, ValidationError> Of(string input)
    {
        Result<string, ValidationError> trimmed = Results.TrimmedNonEmpty("libraryBranchId", input);
        if (!trimmed.IsOk)
        {
            return trimmed.Error;
        }

        // The value is branded only after the input has been validated.
        return new LibraryBranchId(trimmed.Value);
    }

    public override string ToString() => Value;
}
