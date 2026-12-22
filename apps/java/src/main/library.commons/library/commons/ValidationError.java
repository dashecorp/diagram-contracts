package library.commons;

// Faces.md commons: a validation rejection names the field that failed.
public record ValidationError(String field, String message) {
}
