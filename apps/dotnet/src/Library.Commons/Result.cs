namespace Library.Commons;

/// <summary>A value or a rejection, never both: the caller must handle the rejection.</summary>
public sealed class Result<T, TError>
{
    private readonly bool _isOk;
    private readonly T? _value;
    private readonly TError? _error;

    private Result(bool isOk, T? value, TError? error)
    {
        _isOk = isOk;
        _value = value;
        _error = error;
    }

    public bool IsOk => _isOk;

    public T Value => _isOk
        // The constructor sets _value only for an ok result; IsOk already proves that state.
        ? _value!
        : throw new InvalidOperationException("a failed result has no value");

    public TError Error => !_isOk
        // The constructor sets _error only for a failed result; IsOk already proves that state.
        ? _error!
        : throw new InvalidOperationException("an ok result has no error");

    public static Result<T, TError> Ok(T value) => new(true, value, default);

    public static Result<T, TError> Err(TError error) => new(false, default, error);

    // A method that returns a Result returns the value or the rejection itself; the declared return
    // type says which is which, so no call site repeats Result<T, TError>. A rejection stays a value.
    public static implicit operator Result<T, TError>(T value) => Ok(value);

    public static implicit operator Result<T, TError>(TError error) => Err(error);
}

public static class Results
{
    public static Result<string, ValidationError> TrimmedNonEmpty(string field, string input)
    {
        string trimmed = input.Trim();
        if (trimmed.Length == 0)
        {
            return new ValidationError(field, $"{field} must not be empty");
        }

        return trimmed;
    }

    // For a value read back from storage: a stored value that fails its own check is corrupt data,
    // not a rejection for the caller to handle.
    public static T ValueOrThrow<T, TError>(Result<T, TError> result)
        where TError : Exception
    {
        if (!result.IsOk) throw result.Error;
        return result.Value;
    }
}

public sealed class ValidationError : Exception
{
    public ValidationError(string field, string message)
        : base(message)
    {
        Field = field;
    }

    public string Field { get; }
}
