using Library.Commons;
using Microsoft.VisualStudio.TestTools.UnitTesting;

namespace Library.Tests.Commons;

[TestClass]
public sealed class ResultTests
{
    [TestMethod(DisplayName = "valueOrThrow returns the value of an ok result")]
    public void ValueOrThrowReturnsTheValueOfAnOkResult()
    {
        string value = Results.ValueOrThrow(Result<string, ValidationError>.Ok("book-1"));

        Assert.AreEqual("book-1", value);
    }

    [TestMethod(DisplayName = "valueOrThrow throws the error of a failed result, so a corrupt stored value is loud")]
    public void ValueOrThrowThrowsTheErrorOfAFailedResult()
    {
        ValidationError error = new("bookId", "bookId must not be empty");

        ValidationError thrown = Assert.ThrowsExactly<ValidationError>(
            () => Results.ValueOrThrow(Result<string, ValidationError>.Err(error)));

        Assert.AreSame(error, thrown);
    }

    // D122: the 25 characters of Unicode's White_Space property; a platform's own trim can differ from this set.
    private static readonly int[] WhiteSpace =
    {
        0x0009, 0x000A, 0x000B, 0x000C, 0x000D, 0x0020, 0x0085, 0x00A0, 0x1680,
        0x2000, 0x2001, 0x2002, 0x2003, 0x2004, 0x2005, 0x2006, 0x2007, 0x2008, 0x2009, 0x200A,
        0x2028, 0x2029, 0x202F, 0x205F, 0x3000,
    };

    [TestMethod(DisplayName = "trimmedNonEmpty removes exactly the characters of Unicode's White_Space set")]
    public void TrimmedNonEmptyRemovesExactlyTheCharactersOfUnicodesWhiteSpaceSet()
    {
        HashSet<int> whitespace = new HashSet<int>(WhiteSpace);
        Assert.AreEqual(25, whitespace.Count);
        // Every UTF-16 unit but the surrogates, which are not characters on their own.
        for (int unit = 0; unit <= 0xFFFF; unit += 1)
        {
            if (unit >= 0xD800 && unit <= 0xDFFF) continue;
            string character = ((char)unit).ToString();
            Result<string, ValidationError> around =
                Results.TrimmedNonEmpty("bookId", character + "book-1" + character);
            Result<string, ValidationError> alone = Results.TrimmedNonEmpty("bookId", character);
            bool isWhitespace = whitespace.Contains(unit);
            Assert.IsTrue(around.IsOk);
            // Whitespace is trimmed and a text of only it is blank; any other character stays and is a text.
            Assert.AreEqual(
                isWhitespace ? "book-1" : character + "book-1" + character, around.Value, $"U+{unit:X4}");
            Assert.AreEqual(!isWhitespace, alone.IsOk, $"a text of only U+{unit:X4}");
        }

        // Named, because each platform's own trim gets at least one of them wrong.
        foreach (int kept in new int[] { 0x001C, 0x001F, 0x180E, 0x200B, 0x2060, 0xFEFF })
        {
            string text = (char)kept + "book-1" + (char)kept;
            Assert.AreEqual(text, Results.TrimmedNonEmpty("bookId", text).Value, $"U+{kept:X4} stays");
        }

        foreach (int trimmed in new int[] { 0x0085, 0x00A0, 0x2007, 0x202F })
        {
            string text = (char)trimmed + "book-1" + (char)trimmed;
            Assert.AreEqual("book-1", Results.TrimmedNonEmpty("bookId", text).Value, $"U+{trimmed:X4} is trimmed");
        }

        Result<string, ValidationError> inside = Results.TrimmedNonEmpty("title", "\u00A0 The\u00A0Hobbit \u0085");
        Assert.IsTrue(inside.IsOk);
        Assert.AreEqual("The\u00A0Hobbit", inside.Value);
    }
}
